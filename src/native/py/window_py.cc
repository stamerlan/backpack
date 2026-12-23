#include <Python.h>
#include <exception>
#include <functional>
#include <memory>
#include <new>
#include <optional>
#include <string>
#include <utility>
#include <vector>
#include "window.h"
#include "py/interp_view.h"
#include "py/invoke.h"
#include "py/keep.h"

struct WindowObject {
	PyObject_HEAD
	window_t *window;
};

/* Turn a Python iterable of (name, spec) str tuples into dialog filters.
 * Returns std::nullopt with a Python error set on failure.
 */
static std::optional<window_t::filters_t> parse_filters(PyObject *obj) noexcept
{
	PyObject *seq = PySequence_Fast(obj, "filters must be a sequence");
	if (!seq)
		return std::nullopt;

	try {
		window_t::filters_t filters;
		Py_ssize_t n = PySequence_Fast_GET_SIZE(seq);
		for (Py_ssize_t i = 0; i < n; ++i) {
			PyObject *item = PySequence_Fast_GET_ITEM(seq, i);
			const char *name;
			const char *spec;
			if (!PyArg_ParseTuple(item, "ss", &name, &spec)) {
				Py_DECREF(seq);
				return std::nullopt;
			}
			filters.emplace_back(name, spec);
		}
		Py_DECREF(seq);
		return filters;
	} catch (const std::bad_alloc&) {
		PyErr_NoMemory();
	} catch (const std::exception& e) {
		PyErr_SetString(PyExc_RuntimeError, e.what());
	} catch (...) {
		PyErr_SetString(PyExc_RuntimeError, "failed to parse filters");
	}
	Py_DECREF(seq);
	return std::nullopt;
}

/* Call py_cb with (status, paths, error) */
static void call_dialog_cb(PyObject *py_cb, const window_t::paths_t& result)
{
	py::interp_view_t py;
	if (!py)
		return;

	PyObject *paths = PyList_New(0);
	if (paths && result) {
		for (const auto& p : *result) {
			PyObject *s = PyUnicode_FromStringAndSize(
				p.data(), static_cast<Py_ssize_t>(p.size()));
			if (s) {
				PyList_Append(paths, s);
				Py_DECREF(s);
			}
		}
	}
	if (paths) {
		int status = result ? 0 : result.error().code;
		const char *msg = result ? "" : result.error().msg.c_str();
		py::invoke(py_cb, Py_BuildValue("(iNs)", status, paths, msg));
	} else {
		PyErr_WriteUnraisable(py_cb);
	}
}

/* Run show on the UI thread and call py_cb with its result */
static void show_dialog(window_t *w,
	std::function<window_t::paths_t(void)> show, PyObject *py_cb)
{
	std::shared_ptr<PyObject> py_cb_ref = py::keep(py_cb);

	try {
		w->defer([show = std::move(show), py_cb_ref](void) {
			call_dialog_cb(py_cb_ref.get(), show());
		});
	} catch (...) {
		/* the window is gone; teardown is under way */
		call_dialog_cb(py_cb, std::unexpected(op_error_t{
			op_error_t::ABORTED, "the window is closed" }));
	}
}

static PyObject *py_set_title(PyObject *self, PyObject *args)
{
	const char *title;
	if (!PyArg_ParseTuple(args, "s:set_title", &title))
		return nullptr;
	window_t *w = reinterpret_cast<WindowObject *>(self)->window;
	try {
		w->defer([w, title = std::string(title)](void) {
			w->set_title(title);
		});
	} catch (...) {
		/* the window is gone; teardown is under way */
	}
	Py_RETURN_NONE;
}

static PyObject *py_hide(PyObject *self, PyObject *)
{
	window_t *w = reinterpret_cast<WindowObject *>(self)->window;
	try {
		w->defer([w](void) { w->hide(); });
	} catch (...) {
		/* the window is gone; teardown is under way */
	}
	Py_RETURN_NONE;
}

static PyObject *py_set_theme(PyObject *self, PyObject *args)
{
	const char *mode;
	if (!PyArg_ParseTuple(args, "s:set_theme", &mode))
		return nullptr;
	window_t *w = reinterpret_cast<WindowObject *>(self)->window;
	try {
		w->defer([w, mode = std::string(mode)](void) {
			w->set_theme(mode);
		});
	} catch (...) {
		/* the window is gone; teardown is under way */
	}
	Py_RETURN_NONE;
}

static PyObject *py_show_open_dialog(PyObject *self, PyObject *args)
{
	int multiple;
	PyObject *py_filters;
	PyObject *py_cb;
	if (!PyArg_ParseTuple(args, "pOO:show_open_dialog",
			&multiple, &py_filters, &py_cb))
		return nullptr;
	if (!PyCallable_Check(py_cb)) {
		PyErr_SetString(PyExc_TypeError, "cb must be callable");
		return nullptr;
	}
	auto filters = parse_filters(py_filters);
	if (!filters)
		return nullptr;

	window_t *w = reinterpret_cast<WindowObject *>(self)->window;
	show_dialog(w, [w, multiple, filters = std::move(*filters)](void) {
		return w->show_open_dialog(multiple != 0, filters);
	}, py_cb);
	Py_RETURN_NONE;
}

static PyObject *py_show_save_dialog(PyObject *self, PyObject *args)
{
	const char *filename;
	PyObject *py_filters;
	PyObject *py_cb;
	if (!PyArg_ParseTuple(args, "sOO:show_save_dialog",
			&filename, &py_filters, &py_cb))
		return nullptr;
	if (!PyCallable_Check(py_cb)) {
		PyErr_SetString(PyExc_TypeError, "cb must be callable");
		return nullptr;
	}
	auto filters = parse_filters(py_filters);
	if (!filters)
		return nullptr;

	window_t *w = reinterpret_cast<WindowObject *>(self)->window;
	show_dialog(w, [w, filename = std::string(filename),
			filters = std::move(*filters)](void) {
		return w->show_save_dialog(filename, filters);
	}, py_cb);
	Py_RETURN_NONE;
}

static PyMethodDef window_methods[] = {
	{
		"set_title", py_set_title, METH_VARARGS,
		PyDoc_STR("set_title(title) -> None")
	},
	{ "hide", py_hide, METH_NOARGS, PyDoc_STR("hide() -> None") },
	{
		"set_theme", py_set_theme, METH_VARARGS,
		PyDoc_STR("set_theme(mode) -> None")
	},
	{
		"show_open_dialog", py_show_open_dialog, METH_VARARGS,
		PyDoc_STR("show_open_dialog(multiple, filters, cb) -> None")
	},
	{
		"show_save_dialog", py_show_save_dialog, METH_VARARGS,
		PyDoc_STR("show_save_dialog(filename, filters, cb) -> None")
	},
	{ nullptr, nullptr, 0, nullptr },
};

static PyTypeObject WindowType = {
	.ob_base = PyVarObject_HEAD_INIT(nullptr, 0)
	.tp_name = "native.Window",
	.tp_basicsize = sizeof(WindowObject),
	.tp_flags = Py_TPFLAGS_DEFAULT,
	.tp_doc = PyDoc_STR("Native window"),
	.tp_methods = window_methods,
};

PyObject *window_t::to_py(void)
{
	if (PyType_Ready(&WindowType) < 0)
		return nullptr;
	WindowObject *o = PyObject_New(WindowObject, &WindowType);
	if (!o)
		return nullptr;
	o->window = this;
	return reinterpret_cast<PyObject *>(o);
}
