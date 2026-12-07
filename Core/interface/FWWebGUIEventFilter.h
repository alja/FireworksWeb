#ifndef FireworksWeb_Core_FWWebGUIEventFilter_h
#define FireworksWeb_Core_FWWebGUIEventFilter_h

#include "ROOT/REveElement.hxx"
#include "FireworksWeb/Core/interface/FWJson.h"

class CmsShowNavigator;
class FWGUIEventSelector;



class FWWebGUIEventFilter : public ROOT::Experimental::REveElement
{
public:
    FWWebGUIEventFilter(CmsShowNavigator *);
    ~FWWebGUIEventFilter() override;
   // std::list<FWGUIEventSelector *> &guiSelectors() { return m_guiSelectors; }

    int WriteCoreJson(FWJson &j, int rnr_offset) override;
    void setFilterEnabled(bool);
    void toggleFilterEnabled();
    void PublishFilters(const char *arg);

private:
    // std::list<FWGUIEventSelector *> m_guiSelectors;
    CmsShowNavigator *m_navigator{nullptr};
   // std::list<FWGUIEventSelector*> m_guiSelectors;
};

#endif
