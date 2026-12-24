#include "event_queue.h"

#include <chrono>
#include <cstddef>
#include <future>
#include <semaphore>
#include <string>
#include <utility>
#include <vector>

#include <gmock/gmock.h>
#include <gtest/gtest.h>

using testing::Each;
using testing::ElementsAre;
using testing::IsEmpty;

class EventQueue : public testing::Test {
protected:
	/* events passed to record, in order */
	std::vector<std::string> events;
	event_queue_t::callback_t record = [this](std::string event) {
		events.push_back(std::move(event));
	};
	event_queue_t q;
};

TEST_F(EventQueue, SetCbFiresImmediatelyWithOldestEvent)
{
	EXPECT_TRUE(q.push("a"));
	EXPECT_TRUE(q.push("b"));

	EXPECT_TRUE(q.set_cb(record));
	EXPECT_THAT(events, ElementsAre("a"));
}

TEST_F(EventQueue, PushFiresPendingCallbackOnce)
{
	EXPECT_TRUE(q.set_cb(record));
	EXPECT_THAT(events, IsEmpty());

	EXPECT_TRUE(q.push("a"));
	EXPECT_THAT(events, ElementsAre("a"));

	EXPECT_TRUE(q.push("b"));
	EXPECT_THAT(events, ElementsAre("a"));
}

TEST_F(EventQueue, SetCbReplacesPendingCallback)
{
	EXPECT_TRUE(q.set_cb([](std::string event) {
		ADD_FAILURE() << "replaced callback got \"" << event << "\"";
	}));
	EXPECT_TRUE(q.set_cb(record));

	EXPECT_TRUE(q.push("a"));
	EXPECT_TRUE(q.push("b"));
	EXPECT_THAT(events, ElementsAre("a"));
}

TEST_F(EventQueue, DeliversEventsInPushOrder)
{
	EXPECT_TRUE(q.set_cb(record));
	EXPECT_TRUE(q.push("a"));
	EXPECT_TRUE(q.push("b"));
	EXPECT_TRUE(q.push("c"));

	EXPECT_TRUE(q.set_cb(record));
	EXPECT_TRUE(q.push("d"));
	EXPECT_TRUE(q.set_cb(record));
	EXPECT_TRUE(q.set_cb(record));
	EXPECT_THAT(events, ElementsAre("a", "b", "c", "d"));
}

TEST_F(EventQueue, AbortFiresPendingCallbackWithEmptyEvent)
{
	EXPECT_TRUE(q.set_cb(record));

	q.abort();
	EXPECT_THAT(events, ElementsAre(""));

	EXPECT_FALSE(q.push("a"));
	EXPECT_FALSE(q.set_cb(record));
	EXPECT_THAT(events, ElementsAre(""));
}

TEST_F(EventQueue, AbortDropsQueuedEvents)
{
	EXPECT_TRUE(q.push("a"));

	q.abort();
	EXPECT_FALSE(q.set_cb(record));
	EXPECT_FALSE(q.push("b"));
	EXPECT_THAT(events, IsEmpty());
}

TEST_F(EventQueue, RepeatedAbortFiresCallbackOnce)
{
	EXPECT_TRUE(q.set_cb(record));

	q.abort();
	q.abort();
	EXPECT_THAT(events, ElementsAre(""));
}

TEST_F(EventQueue, ConcurrentPushLosesNoEvents)
{
	constexpr std::size_t THREADS = 4;
	constexpr std::size_t EVENTS = 5000;
	constexpr std::chrono::seconds TIMEOUT(10);

	std::binary_semaphore fired(0);
	auto cb = [&](std::string event) {
		record(std::move(event));
		fired.release();
	};

	/* Limits the backlog, so that push() finds both a pending callback and
	 * none. Without it the producers outrun the consumer.
	 */
	std::counting_semaphore<> slots(THREADS / 2);

	/* Declared last to join the threads before the rest is destroyed */
	std::vector<std::future<void>> producers;
	for (std::size_t t = 0; t < THREADS; t++) {
		producers.push_back(std::async(std::launch::async, [&, t] {
			std::string prefix = std::to_string(t) + ":";
			for (std::size_t i = 0; i < EVENTS; i++) {
				ASSERT_TRUE(slots.try_acquire_for(TIMEOUT));
				ASSERT_TRUE(q.push(prefix + std::to_string(i)));
			}
		}));
	}

	for (std::size_t i = 0; i < THREADS * EVENTS; i++) {
		ASSERT_TRUE(q.set_cb(cb));
		ASSERT_TRUE(fired.try_acquire_for(TIMEOUT))
			<< "got only " << i << " events";
		slots.release();
	}

	/* Each thread's events must arrive complete and in order */
	std::vector<std::size_t> next(THREADS);
	for (const std::string& event : events) {
		std::size_t colon;
		std::size_t t = std::stoul(event, &colon);
		ASSERT_EQ(event.substr(colon + 1), std::to_string(next[t]++));
	}
	EXPECT_THAT(next, Each(EVENTS));

	/* Nothing is left in the queue */
	events.clear();
	EXPECT_TRUE(q.set_cb(record));
	EXPECT_THAT(events, IsEmpty());
}
