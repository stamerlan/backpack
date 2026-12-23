#ifndef ERROR_DIALOG_H
#define ERROR_DIALOG_H

#include <string>
#include <string_view>

/* Log a fatal error at CRITICAL and show it to the user: the first line of text
 * is the headline, the rest are the details. A button opens the log. A trace
 * goes to the log only.
 */
void show_fatal(const std::string& text, std::string_view trace = {});

#endif /* ERROR_DIALOG_H */
