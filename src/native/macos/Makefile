# Build the native macOS host. build.sh runs this.
#
#   OUTDIR - build directory with pyconfig.mk from scripts/pyconfig.py
#   CONFIG - Release or Debug

CONFIG ?= Release
OBJDIR := $(OUTDIR)/obj/$(CONFIG)

include $(OUTDIR)/pyconfig.mk

SRCS := \
	event_queue.cc \
	logger.cc \
	script_queue.cc \
	py/core.cc \
	py/event_queue_py.cc \
	py/logger_py.cc \
	py/script_queue_py.cc \
	py/webview_py.cc \
	py/window_py.cc \
	macos/dialog.mm \
	macos/error_dialog.mm \
	macos/macos_log_sink.cc \
	macos/macos_paths.cc \
	macos/macos_webview.mm \
	macos/macos_window.mm \
	macos/main.mm \
	macos/menu.mm
OBJS := $(SRCS:%=$(OBJDIR)/%.o)

FLAGS_Release := -O2
FLAGS_Debug := -O0
FLAGS := $(FLAGS_$(CONFIG)) -g -mmacosx-version-min=$(MACOS_MIN)
CXXFLAGS := $(FLAGS) -std=c++23 -Wall -Wextra -MMD -MP \
	-I.. -isystem "$(PYTHON_INCLUDE)"
LDFLAGS := $(FLAGS) -Wl,-rpath,@executable_path/../Frameworks \
	-Wl,-headerpad_max_install_names
LDLIBS := "$(PYTHON_DYLIB)" -framework Cocoa -framework WebKit \
	-framework UniformTypeIdentifiers

$(OBJDIR)/backpack: $(OBJS)
	$(CXX) $(LDFLAGS) -o $@ $(OBJS) $(LDLIBS)

$(OBJDIR)/%.cc.o: ../%.cc $(OUTDIR)/pyconfig.mk Makefile
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(OBJDIR)/%.mm.o: ../%.mm $(OUTDIR)/pyconfig.mk Makefile
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -fobjc-arc -c -o $@ $<

-include $(OBJS:.o=.d)
