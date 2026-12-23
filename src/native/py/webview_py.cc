#include <Python.h>
#include "webview.h"
#include "window.h"

struct WebViewObject {
	PyObject_HEAD
	webview_t *webview;
	window_t *window;
};

static PyObject *py_close(PyObject *self, PyObject *)
{
	auto *o = reinterpret_cast<WebViewObject *>(self);
	webview_t *wv = o->webview;
	try {
		o->window->defer([wv](void) { wv->close(); });
	} catch (...) {
		/* the window is gone; teardown is under way */
	}
	Py_RETURN_NONE;
}

static PyMethodDef webview_methods[] = {
	{ "close", py_close, METH_NOARGS, PyDoc_STR("close() -> None") },
	{ nullptr, nullptr, 0, nullptr },
};

static PyTypeObject WebViewType = {
	.ob_base = PyVarObject_HEAD_INIT(nullptr, 0)
	.tp_name = "native.WebView",
	.tp_basicsize = sizeof(WebViewObject),
	.tp_flags = Py_TPFLAGS_DEFAULT,
	.tp_doc = PyDoc_STR("Native web view"),
	.tp_methods = webview_methods,
};

PyObject *webview_t::to_py(window_t& window)
{
	if (PyType_Ready(&WebViewType) < 0)
		return nullptr;
	WebViewObject *o = PyObject_New(WebViewObject, &WebViewType);
	if (!o)
		return nullptr;
	o->webview = this;
	o->window = &window;
	return reinterpret_cast<PyObject *>(o);
}
