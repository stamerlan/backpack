#ifndef OP_ERROR_H
#define OP_ERROR_H

#include <string>

/* Why a native operation gave no result */
struct op_error_t {
	/* Python callbacks get the code as their status, 0 means success */
	enum code_t : int {
		ABORTED = 1,	/* the app shuts down */
		CANCELLED = 2,	/* the user dismissed it */
		FAILED = 3,
	};

	code_t code;
	std::string msg;	/* UTF-8 */
};

#endif /* OP_ERROR_H */
