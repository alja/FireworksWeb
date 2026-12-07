#ifndef FireworksWeb_Core_FWJson_h
#define FireworksWeb_Core_FWJson_h

// The JSON type of the REve virtuals that write client messages: REveJson since
// ROOT PR #24491, nlohmann::json in older ROOT versions.
#if __has_include(<ROOT/REveJson.hxx>)
#include <ROOT/REveJson.hxx>
using FWJson = ROOT::Experimental::REveJson;
#else
#include <nlohmann/json.hpp>
using FWJson = nlohmann::json;
#endif

#endif
