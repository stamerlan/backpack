#include "win32_webview.h"
#include <memory>
#include <string_view>
#include <utility>
#include <shellapi.h>
#include <wrl.h>
#include "defer_call.h"
#include "logger.h"
#include "utf8.h"
#include "winerr.h"

/* A string the webview allocated, freed even when a copy of it throws */
using co_str = std::unique_ptr<wchar_t, decltype(&CoTaskMemFree)>;

/* Provide the same API as pywebview */
static constexpr wchar_t api[] =
	L"window.pywebview = window.pywebview || {};\n"
	L"window.pywebview.api = window.pywebview.api || {};\n"
	L"window.pywebview.api.dispatch = function (name) {\n"
	L"    var args = Array.prototype.slice.call(arguments, 1);\n"
	L"    window.chrome.webview.postMessage({ name: name, args: args });\n"
	L"};\n";

/* Links go to the browser, the webview only shows the app */
static void open_external(HWND hwnd, const wchar_t *url)
{
	/* the webview has already put the scheme in lower case */
	std::wstring_view s = url;
	if (s.starts_with(L"http:") || s.starts_with(L"https:")
		|| s.starts_with(L"mailto:"))
		ShellExecuteW(hwnd, L"open", url, nullptr, nullptr,
			SW_SHOWNORMAL);
	else
		logger::warning("link ignored: {}", wstr_to_utf8(s));
}

/* The scheme, host and port of url, or all of it if it has no host */
static std::wstring_view origin_of(std::wstring_view url)
{
	size_t host = url.find(L"://");
	if (host == url.npos)
		return url;
	return url.substr(0, url.find_first_of(L"/?#", host + 3));
}

void win32_webview_t::create(HWND parent_hwnd, const std::wstring& user_data,
	const std::wstring& assets)
{
	hwnd = parent_hwnd;
	assets_dir = assets;

	HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(
		nullptr, user_data.c_str(), nullptr,
		Microsoft::WRL::Callback<
			ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
		>(
			this, &win32_webview_t::on_env_created
		).Get()
	);
	if (FAILED(hr))
		defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
}

void win32_webview_t::navigate(const std::wstring& url) const noexcept
{
	if (core)
		core->Navigate(url.c_str());
}

void win32_webview_t::resize(const RECT& r) const noexcept
{
	if (ctrl)
		ctrl->put_Bounds(r);
}

void win32_webview_t::close(void)
{
	if (closed)
		return;
	closed = true;

	if (ctrl)
		ctrl->Close();

	core.Reset();
	ctrl.Reset();
	env.Reset();

	ShowWindow(hwnd, SW_HIDE);
	if (on_closed)
		on_closed();
}

void win32_webview_t::execute_script(const std::string& script,
	std::function<void(const op_error_t&)> on_error)
{
	if (!core) {
		on_error({ op_error_t::ABORTED, "the webview is closed" });
		return;
	}

	HRESULT hr = core->ExecuteScript(
		utf8_to_wstr(script).c_str(),
		Microsoft::WRL::Callback<
			ICoreWebView2ExecuteScriptCompletedHandler
		>(
			[on_error] (HRESULT hr, LPCWSTR) -> HRESULT {
				if (FAILED(hr))
					on_error(to_op_error(hr));
				return S_OK;
			}
		).Get());
	if (FAILED(hr))
		on_error(to_op_error(hr));
}

const char *win32_webview_t::post_func(void) const noexcept
{
	return "window.chrome.webview.postMessage";
}

HRESULT win32_webview_t::on_env_created(HRESULT hr, ICoreWebView2Environment *e)
{
	if (FAILED(hr)) {
		defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
		return S_OK;
	}
	env = e;

	auto handler = Microsoft::WRL::Callback<
		ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
	>(
		this, &win32_webview_t::on_ctrl_created
	);

	/* Transparent default background, so the parent window's theme color
	 * shows until the page paints.
	 */
	Microsoft::WRL::ComPtr<ICoreWebView2Environment10> env10;
	Microsoft::WRL::ComPtr<ICoreWebView2ControllerOptions> opts;
	Microsoft::WRL::ComPtr<ICoreWebView2ControllerOptions3> opts3;
	if (SUCCEEDED(env.As(&env10)) &&
		SUCCEEDED(env10->CreateCoreWebView2ControllerOptions(&opts)) &&
		SUCCEEDED(opts.As(&opts3)) &&
		SUCCEEDED(opts3->put_DefaultBackgroundColor({ 0, 0, 0, 0 }))
	)
		hr = env10->CreateCoreWebView2ControllerWithOptions(
			hwnd, opts.Get(), handler.Get());
	else
		hr = env->CreateCoreWebView2Controller(hwnd, handler.Get());
	if (FAILED(hr))
		defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
	return S_OK;
}

HRESULT win32_webview_t::on_ctrl_created(HRESULT hr, ICoreWebView2Controller *c)
{
	if (FAILED(hr)) {
		defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
		return S_OK;
	}

	ctrl = c;

	hr = ctrl->get_CoreWebView2(&core);
	if (FAILED(hr)) {
		defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
		return S_OK;
	}

	if (!assets_dir.empty()) {
		Microsoft::WRL::ComPtr<ICoreWebView2_3> core3;
		if (SUCCEEDED(core.As(&core3)))
			core3->SetVirtualHostNameToFolderMapping(
				L"assets", assets_dir.c_str(),
				COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
	}

	/* SmartScreen looks up each navigation online, which holds the first
	 * page parsing. The webview only loads the app's own UI, so the check
	 * protects nothing.
	 */
	Microsoft::WRL::ComPtr<ICoreWebView2Settings> settings;
	Microsoft::WRL::ComPtr<ICoreWebView2Settings8> settings8;
	if (SUCCEEDED(core->get_Settings(&settings)) &&
		SUCCEEDED(settings.As(&settings8))
	)
		settings8->put_IsReputationCheckingRequired(FALSE);

	EventRegistrationToken token;
	core->add_WebMessageReceived(
		Microsoft::WRL::Callback<
			ICoreWebView2WebMessageReceivedEventHandler
		>(
			this, &win32_webview_t::on_web_msg_received
		).Get(),
		&token
	);

	core->add_NavigationCompleted(
		Microsoft::WRL::Callback<
			ICoreWebView2NavigationCompletedEventHandler
		>(
			[this](
				ICoreWebView2 *,
				ICoreWebView2NavigationCompletedEventArgs *args
			) -> HRESULT {
				if (!on_load)
					return S_OK;
				BOOL success = FALSE;
				COREWEBVIEW2_WEB_ERROR_STATUS status =
					COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
				int http = 0;
				if (args) {
					args->get_IsSuccess(&success);
					args->get_WebErrorStatus(&status);
					Microsoft::WRL::ComPtr<
						ICoreWebView2NavigationCompletedEventArgs2
					> args2;
					if (SUCCEEDED(args->QueryInterface(
						IID_PPV_ARGS(&args2))))
						args2->get_HttpStatusCode(&http);
				}
				on_load(success == TRUE, status, http);
				return S_OK;
			}
		).Get(),
		&token
	);

	core->add_DocumentTitleChanged(
		Microsoft::WRL::Callback<
			ICoreWebView2DocumentTitleChangedEventHandler
		>(
			[this](ICoreWebView2 *sender, IUnknown *) -> HRESULT {
				if (!on_title)
					return S_OK;
				LPWSTR raw = nullptr;
				sender->get_DocumentTitle(&raw);
				co_str title(raw, CoTaskMemFree);
				on_title(title ? title.get() : L"");
				return S_OK;
			}
		).Get(),
		&token
	);

	core->add_ProcessFailed(
		Microsoft::WRL::Callback<
			ICoreWebView2ProcessFailedEventHandler
		>(
			[this](
				ICoreWebView2 *,
				ICoreWebView2ProcessFailedEventArgs *args
			) -> HRESULT {
				if (!on_process_failed || !args)
					return S_OK;
				COREWEBVIEW2_PROCESS_FAILED_KIND kind =
					COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
				args->get_ProcessFailedKind(&kind);
				COREWEBVIEW2_PROCESS_FAILED_REASON reason =
					COREWEBVIEW2_PROCESS_FAILED_REASON_UNEXPECTED;
				int exit_code = 0;
				Microsoft::WRL::ComPtr<
					ICoreWebView2ProcessFailedEventArgs2
				> args2;
				if (SUCCEEDED(args->QueryInterface(
					IID_PPV_ARGS(&args2)))) {
					args2->get_Reason(&reason);
					args2->get_ExitCode(&exit_code);
				}
				on_process_failed(kind, reason, exit_code);
				return S_OK;
			}
		).Get(),
		&token
	);

	core->add_NavigationStarting(
		Microsoft::WRL::Callback<
			ICoreWebView2NavigationStartingEventHandler
		>(
			[this](
				ICoreWebView2 *sender,
				ICoreWebView2NavigationStartingEventArgs *args
			) -> HRESULT {
				BOOL by_user = FALSE;
				if (!args || FAILED(args->get_IsUserInitiated(&by_user))
					|| !by_user)
					return S_OK;
				LPWSTR raw = nullptr;
				args->get_Uri(&raw);
				co_str url(raw, CoTaskMemFree);
				raw = nullptr;
				sender->get_Source(&raw);
				co_str own(raw, CoTaskMemFree);
				/* loading the app itself counts as user initiated */
				if (!url || !own || !*own
					|| wcscmp(own.get(), L"about:blank") == 0
					|| origin_of(url.get()) == origin_of(own.get()))
					return S_OK;
				args->put_Cancel(TRUE);
				open_external(hwnd, url.get());
				return S_OK;
			}
		).Get(),
		&token
	);

	core->add_NewWindowRequested(
		Microsoft::WRL::Callback<
			ICoreWebView2NewWindowRequestedEventHandler
		>(
			[this](
				ICoreWebView2 *,
				ICoreWebView2NewWindowRequestedEventArgs *args
			) -> HRESULT {
				if (!args)
					return S_OK;
				args->put_Handled(TRUE);
				LPWSTR raw = nullptr;
				args->get_Uri(&raw);
				co_str url(raw, CoTaskMemFree);
				if (url)
					open_external(hwnd, url.get());
				return S_OK;
			}
		).Get(),
		&token
	);

	core->add_WindowCloseRequested(
		Microsoft::WRL::Callback<
			ICoreWebView2WindowCloseRequestedEventHandler
		>(
			[this](ICoreWebView2 *, IUnknown *) -> HRESULT {
				if (on_close_requested)
					on_close_requested();
				return S_OK;
			}
		).Get(),
		&token
	);

	core->AddScriptToExecuteOnDocumentCreated(api,
		Microsoft::WRL::Callback<
			ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler
		>(
			[](HRESULT, LPCWSTR) -> HRESULT { return S_OK; }
		).Get()
	);

	RECT bounds = {};
	GetClientRect(hwnd, &bounds);
	ctrl->put_Bounds(bounds);

	defer_call(hwnd, [this, hr] { if (on_create) on_create(hr); });
	return S_OK;
}

HRESULT win32_webview_t::on_web_msg_received(
	ICoreWebView2 *sender,
	ICoreWebView2WebMessageReceivedEventArgs *args)
{
	(void)sender;

	if (!args)
		return S_OK;

	try {
		LPWSTR raw = nullptr;
		/* fails with E_INVALIDARG when the message is not a string */
		if (SUCCEEDED(args->TryGetWebMessageAsString(&raw)) && raw) {
			co_str msg(raw, CoTaskMemFree);
			if (on_str_msg)
				on_str_msg(wstr_to_utf8(msg.get()));
			return S_OK;
		}

		if (FAILED(args->get_WebMessageAsJson(&raw)) || !raw)
			return S_OK;
		co_str msg(raw, CoTaskMemFree);
		std::string json = wstr_to_utf8(msg.get());

		if (on_msg)
			on_msg(json);
	} catch (const std::exception& e) {
		logger::warning("web message dropped: {}", e.what());
	} catch (...) {
		logger::warning("web message dropped: unknown exception");
	}

	return S_OK;
}
