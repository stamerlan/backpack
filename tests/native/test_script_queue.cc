#include "script_queue.h"

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <deque>
#include <expected>
#include <functional>
#include <future>
#include <mutex>
#include <semaphore>
#include <stdexcept>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

#include <gmock/gmock.h>
#include <gtest/gtest.h>

using testing::_;
using testing::Each;
using testing::ElementsAre;
using testing::FieldsAre;
using testing::IsEmpty;
using testing::SizeIs;

/* The thread calling run_deferred() plays the UI thread */
class fake_window_t : public window_t {
public:
	/* released on every defer() */
	std::counting_semaphore<> deferred{0};

	void defer(std::function<void(void)> fn) override
	{
		{
			std::lock_guard lock(mut);
			if (gone)
				throw std::runtime_error("the window is gone");
			fns.push_back(std::move(fn));
		}
		deferred.release();
	}

	/* Run the oldest deferred call, false when there is none */
	bool run_deferred(void)
	{
		std::function<void(void)> fn;
		{
			std::lock_guard lock(mut);
			if (fns.empty())
				return false;
			fn = std::move(fns.front());
			fns.pop_front();
		}
		fn();
		return true;
	}

	/* Drop the deferred calls and reject new ones */
	void destroy(void)
	{
		std::lock_guard lock(mut);
		gone = true;
		fns.clear();
	}

	MOCK_METHOD(void, set_title, (const std::string&), (override));
	MOCK_METHOD(void, hide, (), (override));
	MOCK_METHOD(void, set_theme, (const std::string&), (override));
	MOCK_METHOD(paths_t, show_open_dialog, (bool, const filters_t&),
		(override));
	MOCK_METHOD(paths_t, show_save_dialog,
		(const std::string&, const filters_t&), (override));

private:
	std::mutex mut;
	std::deque<std::function<void(void)>> fns;
	bool gone = false;
};

/* Text between the first before and the next after */
static std::string between(const std::string& s, const std::string& before,
	const std::string& after)
{
	std::size_t start = s.find(before);
	if (start == std::string::npos)
		throw std::runtime_error("no \"" + before + "\" in " + s);
	start += before.size();
	return s.substr(start, s.find(after, start) - start);
}

/* Records the started scripts instead of running them */
class fake_webview_t : public webview_t {
public:
	using on_error_t = std::function<void(const op_error_t&)>;

	std::vector<std::string> scripts;	/* without the wrapper */
	std::vector<uint64_t> ids;
	std::vector<on_error_t> on_errors;

	/* if set, called when a script starts */
	std::function<void(const on_error_t&)> on_start;

	void execute_script(const std::string& js, on_error_t on_error) override
	{
		scripts.push_back(between(js, "Promise.resolve(", ")\n"));
		ids.push_back(std::stoull(
			between(js, "fake_post(\"script_cb:", ":\"")));
		on_errors.push_back(on_error);
		if (on_start)
			on_start(on_error);
	}

	const char *post_func(void) const noexcept override
	{
		return "fake_post";
	}

	MOCK_METHOD(void, close, (), (override));
};

class ScriptQueue : public testing::Test {
protected:
	/* script, status (0 or op_error_t::code_t), JSON or error text */
	using settled_t = std::tuple<std::string, int, std::string>;

	fake_window_t window;
	fake_webview_t view;
	std::vector<settled_t> settled;	/* fired callbacks, in order */
	script_queue_t q{window, view};

	/* Queue a script, its callback adds to settled */
	bool exec(const std::string& script)
	{
		return q.exec_script(script,
			[this, script](const script_queue_t::result_t& res) {
				settled.emplace_back(script,
					res ? 0 : res.error().code,
					res ? *res : res.error().msg);
			});
	}

	/* Post a result the way the script wrapper does */
	bool post(uint64_t id, const std::string& json)
	{
		return q.process_cpl_msg(
			"script_cb:" + std::to_string(id) + ":" + json);
	}
};

TEST_F(ScriptQueue, StartsScriptsInSubmissionOrder)
{
	EXPECT_TRUE(exec("a()"));
	EXPECT_TRUE(exec("b()"));
	EXPECT_TRUE(exec("c()"));
	EXPECT_THAT(view.scripts, IsEmpty());

	while (window.run_deferred())
		;
	EXPECT_THAT(view.scripts, ElementsAre("a()", "b()", "c()"));
	EXPECT_THAT(settled, IsEmpty());
}

TEST_F(ScriptQueue, ResultFiresCallbackOnce)
{
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());

	EXPECT_TRUE(post(view.ids[0], "{\"x\":1}"));
	EXPECT_THAT(settled, ElementsAre(FieldsAre("a()", 0, "{\"x\":1}")));

	EXPECT_TRUE(post(view.ids[0], "2"));
	EXPECT_THAT(settled, SizeIs(1));
}

TEST_F(ScriptQueue, JsErrorFiresCallbackOnce)
{
	const std::string err = "{\"name\":\"TypeError\","
		"\"pywebviewJavascriptError420\":true,\"message\":\"a: b\"}";

	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());

	EXPECT_TRUE(post(view.ids[0], err));
	EXPECT_TRUE(post(view.ids[0], err));
	EXPECT_THAT(settled, ElementsAre(FieldsAre("a()", 0, err)));
}

TEST_F(ScriptQueue, StartFailureFiresCallbackOnce)
{
	view.on_start = [](const fake_webview_t::on_error_t& on_error) {
		on_error({ op_error_t::FAILED, "no start" });
	};
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());
	EXPECT_THAT(settled, ElementsAre(
		FieldsAre("a()", op_error_t::FAILED, "no start")));

	EXPECT_TRUE(post(view.ids[0], "1"));
	EXPECT_THAT(settled, SizeIs(1));
}

TEST_F(ScriptQueue, LateStartFailureFiresCallbackOnce)
{
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());
	EXPECT_THAT(settled, IsEmpty());

	view.on_errors[0]({ op_error_t::ABORTED, "closed" });
	EXPECT_THAT(settled, ElementsAre(
		FieldsAre("a()", op_error_t::ABORTED, "closed")));

	EXPECT_TRUE(post(view.ids[0], "1"));
	EXPECT_THAT(settled, SizeIs(1));
}

TEST_F(ScriptQueue, StartExceptionFiresCallbackOnce)
{
	view.on_start = [](const fake_webview_t::on_error_t&) {
		throw std::runtime_error("thrown");
	};
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());
	EXPECT_THAT(settled, ElementsAre(
		FieldsAre("a()", op_error_t::FAILED, "thrown")));

	EXPECT_TRUE(post(view.ids[0], "1"));
	EXPECT_THAT(settled, SizeIs(1));
}

TEST_F(ScriptQueue, IgnoresOtherMessages)
{
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());
	std::string id = std::to_string(view.ids[0]);

	EXPECT_FALSE(q.process_cpl_msg(""));
	EXPECT_FALSE(q.process_cpl_msg("{\"name\":\"open\",\"args\":[]}"));
	EXPECT_FALSE(q.process_cpl_msg(id + ":1"));
	EXPECT_FALSE(q.process_cpl_msg(" script_cb:" + id + ":1"));
	EXPECT_FALSE(q.process_cpl_msg("script_cb:"));
	EXPECT_FALSE(q.process_cpl_msg("script_cb::1"));
	EXPECT_FALSE(q.process_cpl_msg("script_cb:x:1"));
	EXPECT_FALSE(q.process_cpl_msg("script_cb:" + id));
	EXPECT_THAT(settled, IsEmpty());
}

TEST_F(ScriptQueue, DropsResultOfUnknownScript)
{
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());

	EXPECT_TRUE(post(view.ids[0] + 1, "1"));
	EXPECT_THAT(settled, IsEmpty());

	EXPECT_TRUE(post(view.ids[0], "2"));
	EXPECT_THAT(settled, ElementsAre(FieldsAre("a()", 0, "2")));
}

TEST_F(ScriptQueue, SettleScriptIgnoresSettledId)
{
	EXPECT_TRUE(exec("a()"));
	ASSERT_TRUE(window.run_deferred());

	q.settle_script(view.ids[0], "1");
	q.settle_script(view.ids[0], "2");
	q.settle_script(view.ids[0], std::unexpected(op_error_t{
		op_error_t::FAILED, "failed" }));
	EXPECT_THAT(settled, ElementsAre(FieldsAre("a()", 0, "1")));
}

TEST_F(ScriptQueue, AbortSettlesPendingScripts)
{
	EXPECT_TRUE(exec("running()"));
	EXPECT_TRUE(exec("queued()"));
	ASSERT_TRUE(window.run_deferred());

	/* Without the UI thread's help, so on the calling thread */
	q.abort();
	EXPECT_THAT(settled, ElementsAre(
		FieldsAre("running()", op_error_t::ABORTED, _),
		FieldsAre("queued()", op_error_t::ABORTED, _)));

	/* The late result is dropped, the queued script never starts */
	EXPECT_TRUE(post(view.ids[0], "1"));
	EXPECT_TRUE(window.run_deferred());
	EXPECT_THAT(view.scripts, ElementsAre("running()"));

	q.abort();
	EXPECT_THAT(settled, SizeIs(2));
}

TEST_F(ScriptQueue, AbortRejectsNewScripts)
{
	q.abort();
	EXPECT_FALSE(exec("a()"));
	EXPECT_FALSE(window.run_deferred());
	EXPECT_THAT(settled, IsEmpty());
}

TEST_F(ScriptQueue, FiresOnCallingThreadWhenWindowIsGone)
{
	EXPECT_TRUE(exec("a()"));
	window.destroy();
	EXPECT_THAT(settled, IsEmpty());

	/* No UI thread to run the callbacks, so exec_script() does. That
	 * includes the scripts the window dropped.
	 */
	EXPECT_TRUE(exec("b()"));
	EXPECT_THAT(settled, ElementsAre(
		FieldsAre("a()", op_error_t::ABORTED, _),
		FieldsAre("b()", op_error_t::ABORTED, _)));

	EXPECT_FALSE(exec("c()"));
	EXPECT_THAT(settled, SizeIs(2));
	EXPECT_THAT(view.scripts, IsEmpty());
}

TEST_F(ScriptQueue, ConcurrentExecSettledOutOfOrder)
{
	constexpr std::size_t THREADS = 4;
	constexpr std::size_t SCRIPTS = 1000;
	constexpr std::size_t BATCH = 7;
	constexpr std::chrono::seconds TIMEOUT(10);

	/* Declared last to join the threads before the rest is destroyed */
	std::vector<std::future<void>> producers;
	for (std::size_t t = 0; t < THREADS; t++) {
		producers.push_back(std::async(std::launch::async, [&, t] {
			std::string prefix = std::to_string(t) + ":";
			for (std::size_t i = 0; i < SCRIPTS; i++)
				ASSERT_TRUE(exec(prefix + std::to_string(i)));
		}));
	}

	/* Settle in batches, the last started script first. The result is the
	 * script itself.
	 */
	std::size_t batch_start = 0;
	for (std::size_t n = 1; n <= THREADS * SCRIPTS; n++) {
		ASSERT_TRUE(window.deferred.try_acquire_for(TIMEOUT))
			<< "got only " << n - 1 << " scripts";
		ASSERT_TRUE(window.run_deferred());
		ASSERT_THAT(view.scripts, SizeIs(n));

		if (n - batch_start < BATCH && n < THREADS * SCRIPTS)
			continue;
		for (std::size_t i = n; i-- > batch_start;)
			ASSERT_TRUE(post(view.ids[i], view.scripts[i]));
		batch_start = n;
	}

	/* Each thread's scripts must start in order */
	std::vector<std::size_t> next(THREADS);
	for (const std::string& script : view.scripts) {
		std::size_t colon;
		std::size_t t = std::stoul(script, &colon);
		ASSERT_EQ(script.substr(colon + 1), std::to_string(next[t]++));
	}
	EXPECT_THAT(next, Each(SCRIPTS));

	/* Each callback must get its own result */
	EXPECT_THAT(settled, SizeIs(THREADS * SCRIPTS));
	for (const auto& [script, status, payload] : settled) {
		ASSERT_EQ(status, 0);
		ASSERT_EQ(payload, script);
	}
}
