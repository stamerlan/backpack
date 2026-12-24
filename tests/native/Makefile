# Build the native tests on macOS. test.sh runs this.
#
#   OUTDIR   - build directory
#   SANITIZE - address or thread

SANITIZE ?= address
ROOT := ../..
OBJDIR := $(OUTDIR)/obj/tests-$(SANITIZE)
GTEST := lib/googletest/googletest
GMOCK := lib/googletest/googlemock

# relative to the repository root
SRCS := \
	$(GTEST)/src/gtest-all.cc \
	$(GMOCK)/src/gmock-all.cc \
	$(GMOCK)/src/gmock_main.cc \
	src/native/event_queue.cc \
	src/native/logger.cc \
	src/native/script_queue.cc \
	tests/native/test_event_queue.cc \
	tests/native/test_script_queue.cc
OBJS := $(SRCS:%=$(OBJDIR)/%.o)

FLAGS := -O1 -g -fno-omit-frame-pointer -pthread -fsanitize=$(SANITIZE)
CXXFLAGS := $(FLAGS) -std=c++23 -Wall -Wextra -MMD -MP \
	-I$(ROOT)/src/native \
	-isystem $(ROOT)/$(GTEST)/include -isystem $(ROOT)/$(GTEST) \
	-isystem $(ROOT)/$(GMOCK)/include -isystem $(ROOT)/$(GMOCK)

$(OUTDIR)/tests/tests-$(SANITIZE): $(OBJS)
	@mkdir -p $(@D)
	$(CXX) $(FLAGS) -o $@ $(OBJS)

$(OBJDIR)/%.cc.o: $(ROOT)/%.cc Makefile
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

-include $(OBJS:.o=.d)
