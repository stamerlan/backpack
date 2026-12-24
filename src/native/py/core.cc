#include "py/core.h"

#include <Python.h>
#include <memory>
#include <stdexcept>
#include <string>

#include "logger.h"
#include "paths.h"
#include "py/interp_view.h"

using py_ref = std::unique_ptr<PyObject, decltype(&Py_DecRef)>;

/* Take the raised Python exception and return it as "Type: message".
 * The caller must hold GIL.
 */
static std::string get_py_exception(void)
{
	PyObject *exc = PyErr_GetRaisedException();
	if (!exc)
		return "unknown Python error";
	std::string msg = Py_TYPE(exc)->tp_name;
	if (PyObject *s = PyObject_Str(exc)) {
		if (const char *u = PyUnicode_AsUTF8(s)) {
			if (*u) {
				msg += ": ";
				msg += u;
			}
		}
		Py_DECREF(s);
	}
	PyErr_Clear();
	Py_DECREF(exc);
	return msg;
}

/* Build the app host that Core drives, injecting the Python objects over the
 * native window, webview and queues, and the app's folders. Returns a new
 * reference, or nullptr with a Python error set.
 */
static PyObject *build_host(window_t& window, webview_t& webview,
	event_queue_t& event_q, script_queue_t& script_q)
{
	py_ref py_window(window.to_py(), Py_DecRef);
	if (!py_window)
		return nullptr;
	py_ref py_webview(webview.to_py(window), Py_DecRef);
	if (!py_webview)
		return nullptr;
	py_ref py_event_q(event_q.to_py(), Py_DecRef);
	if (!py_event_q)
		return nullptr;
	py_ref py_script_q(script_q.to_py(), Py_DecRef);
	if (!py_script_q)
		return nullptr;

	py_ref mod(PyImport_ImportModule("native.app_host"), Py_DecRef);
	if (!mod)
		return nullptr;
	py_ref cls(PyObject_GetAttrString(mod.get(), "NativeAppHost"),
		Py_DecRef);
	if (!cls)
		return nullptr;

	std::u8string data = appdata().u8string();
	std::u8string cache = appcache().u8string();
	std::u8string logs = applogs().u8string();
	return PyObject_CallFunction(cls.get(), "OOOOsss", py_window.get(),
		py_webview.get(), py_event_q.get(), py_script_q.get(),
		reinterpret_cast<const char *>(data.c_str()),
		reinterpret_cast<const char *>(cache.c_str()),
		reinterpret_cast<const char *>(logs.c_str()));
}

/* Import native.logger and call setup() */
static void setup_logger(void)
{
	PyObject *py_logger = logger::instance().to_py();
	PyObject *ret = nullptr;
	if (py_logger) {
		PyObject *mod = PyImport_ImportModule("native.logger");
		if (mod) {
			ret = PyObject_CallMethod(mod, "setup", "O", py_logger);
			Py_DECREF(mod);
		}
		Py_DECREF(py_logger);
	}

	if (ret)
		Py_DECREF(ret);
	else
		logger::error("py logger setup failed: {}", get_py_exception());
	logger::debug("python log ready");
}

void py::run_core(window_t& window, webview_t& webview, event_queue_t& event_q,
	script_queue_t& script_q)
{
	py::interp_view_t py;
	if (!py)
		throw std::runtime_error("python attach failed");
	setup_logger();

	py_ref host(build_host(window, webview, event_q, script_q), Py_DecRef);
	if (!host)
		throw std::runtime_error(get_py_exception());
	logger::debug("app host ready");

	PyObject *core = PyImport_ImportModule("backpack");
	if (core) {
		PyObject *r = PyObject_CallMethod(
			core, "main", "O", host.get());
		if (!r)
			PyErr_Print();
		else
			Py_DECREF(r);
		Py_DECREF(core);
	} else {
		PyErr_Print();
	}
}
