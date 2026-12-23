#include <Python.h>
#include <string>
#include "script_queue.h"
#include "py/interp_view.h"
#include "py/invoke.h"
#include "py/keep.h"

struct ScriptQueueObject {
	PyObject_HEAD
	script_queue_t *queue;
};

static PyObject *py_exec_script(PyObject *self, PyObject *args)
{
	const char *script;
	PyObject *cb;
	if (!PyArg_ParseTuple(args, "sO:exec_script", &script, &cb))
		return nullptr;
	if (!PyCallable_Check(cb)) {
		PyErr_SetString(PyExc_TypeError, "cb must be callable");
		return nullptr;
	}
	script_queue_t *q = reinterpret_cast<ScriptQueueObject *>(self)->queue;
	std::shared_ptr<PyObject> ref = py::keep(cb);
	bool ok = q->exec_script(script,
		[ref](const script_queue_t::result_t& result) {
			int status = result ? 0 : result.error().code;
			const std::string& payload =
				result ? *result : result.error().msg;
			py::interp_view_t py;
			if (!py)
				return;
			py::invoke(ref.get(), Py_BuildValue("(is#)",
				status, payload.data(),
				static_cast<Py_ssize_t>(payload.size())));
		});
	if (!ok)
		Py_RETURN_FALSE;
	Py_RETURN_TRUE;
}

static PyMethodDef script_queue_methods[] = {
	{
		"exec_script", py_exec_script, METH_VARARGS,
		PyDoc_STR("exec_script(script, cb) -> bool\n\n"
			"Queue a frontend script; scripts run one at a time in "
			"submission order. cb settles once with "
			"(status, payload): 0 and the JSON result on success, "
			"an op_error_t code and the error text on failure. "
			"Returns False without submitting if the queue is "
			"aborted.")
	},
	{ nullptr, nullptr, 0, nullptr },
};

static PyTypeObject ScriptQueueType = {
	.ob_base = PyVarObject_HEAD_INIT(nullptr, 0)
	.tp_name = "native.ScriptQueue",
	.tp_basicsize = sizeof(ScriptQueueObject),
	.tp_flags = Py_TPFLAGS_DEFAULT,
	.tp_doc = PyDoc_STR("Outbound js scripts, running one at a time"),
	.tp_methods = script_queue_methods,
};

PyObject *script_queue_t::to_py(void)
{
	if (PyType_Ready(&ScriptQueueType) < 0)
		return nullptr;
	ScriptQueueObject *o =
		PyObject_New(ScriptQueueObject, &ScriptQueueType);
	if (!o)
		return nullptr;
	o->queue = this;
	return reinterpret_cast<PyObject *>(o);
}
