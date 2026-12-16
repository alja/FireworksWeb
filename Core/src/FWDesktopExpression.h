#ifndef FireworksWeb_Core_FWDesktopExpression_h
#define FireworksWeb_Core_FWDesktopExpression_h

// Collection filter expressions of older configurations, e.g. written by desktop Fireworks (cmsShow), in the format
// of FireworksWeb.
//
// Desktop Fireworks filters a collection with a StringCutObjectSelector expression on the item's methods, e.g.
// "pt > 20 & hadronicOverEm < 0.05" (parentheses optional), and still reads its older format "$.pt() > 20", where
// "$." stands for the item (Fireworks/Core/src/expressionFormatHelpers.cc). FireworksWeb compiles the expression as
// C++ on the item i: "i.pt() > 20 && i.hadronicOverEm() < 0.05". An expression that already uses i, as FireworksWeb's
// own configurations do, is returned as it is.

#include <cctype>
#include <set>
#include <string>

namespace fireworks {

  inline std::string desktopExpressionToWeb(const std::string &in) {
    static const std::set<std::string> kKeep{"true", "false", "abs",  "fabs", "sqrt",  "pow",   "exp",
                                             "log",  "log10", "sin",  "cos",  "tan",   "asin",  "acos",
                                             "atan", "atan2", "sinh", "cosh", "tanh",  "floor", "ceil",
                                             "min",  "max"};
    auto identStart = [](char c) { return std::isalpha((unsigned char)c) || c == '_'; };
    auto identChar = [](char c) { return std::isalnum((unsigned char)c) || c == '_'; };
    const size_t n = in.size();
    auto nextNonSpace = [&](size_t k) {
      while (k < n && (in[k] == ' ' || in[k] == '\t'))
        ++k;
      return k < n ? in[k] : '\0';
    };

    // FireworksWeb's format already: the item i, followed by '.'
    for (size_t k = 0; k < n; ++k) {
      if (in[k] == 'i' && (k == 0 || (!identChar(in[k - 1]) && in[k - 1] != '.' && in[k - 1] != '$')) &&
          (k + 1 == n || !identChar(in[k + 1])) && nextNonSpace(k + 1) == '.')
        return in;
    }

    std::string out;
    char prev = '\0';  // the last non-space character written
    size_t k = 0;
    while (k < n) {
      char c = in[k];
      if (c == '$' && k + 1 < n && in[k + 1] == '.') {  // the older format: "$." is the item
        out += "i.";
        prev = '.';
        k += 2;
      } else if (c == '\'' || c == '"') {  // a string, as it is
        size_t e = in.find(c, k + 1);
        e = e == std::string::npos ? n : e + 1;
        out += in.substr(k, e - k);
        prev = c;
        k = e;
      } else if (std::isdigit((unsigned char)c) || (c == '.' && k + 1 < n && std::isdigit((unsigned char)in[k + 1]))) {
        size_t b = k;
        while (k < n && (std::isdigit((unsigned char)in[k]) || in[k] == '.'))
          ++k;
        if (k < n && (in[k] == 'e' || in[k] == 'E')) {
          size_t e = k + 1;
          if (e < n && (in[e] == '+' || in[e] == '-'))
            ++e;
          if (e < n && std::isdigit((unsigned char)in[e])) {
            k = e;
            while (k < n && std::isdigit((unsigned char)in[k]))
              ++k;
          }
        }
        out += in.substr(b, k - b);
        prev = '0';
      } else if (identStart(c)) {
        size_t b = k;
        while (k < n && identChar(in[k]))
          ++k;
        std::string id = in.substr(b, k - b);
        char next = nextNonSpace(k);
        if (prev == '.') {  // a member: a method, called with or without parentheses
          out += id;
          if (next != '(')
            out += "()";
        } else if (kKeep.count(id) && (next == '(' || id == "true" || id == "false")) {
          out += id;
        } else {  // a method of the item
          out += "i." + id;
          if (next != '(')
            out += "()";
        }
        prev = 'a';
      } else if ((c == '&' || c == '|') && !(k + 1 < n && in[k + 1] == c)) {  // single & and | are logical
        out += c;
        out += c;
        prev = c;
        ++k;
      } else if (c == '=' && !(k + 1 < n && in[k + 1] == '=') && prev != '=' && prev != '!' && prev != '<' &&
                 prev != '>') {
        out += "==";
        prev = '=';
        ++k;
      } else if ((c == '&' || c == '|' || c == '=') && k + 1 < n && in[k + 1] == c) {  // && || ==
        out += c;
        out += c;
        prev = c;
        k += 2;
      } else {
        out += c;
        if (c != ' ' && c != '\t')
          prev = c;
        ++k;
      }
    }
    return out;
  }

}  // namespace fireworks

#endif
