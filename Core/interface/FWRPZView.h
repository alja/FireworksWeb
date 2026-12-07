
#ifndef FireworksWeb_Core_FWRPZView_h
#define FireworksWeb_Core_FWRPZView_h

#include "FireworksWeb/Core/interface/FW3DView.h"
#include "FireworksWeb/Core/interface/FWJson.h"

#include "FireworksWeb/Core/interface/FWDoubleParameter.h"
#include "FireworksWeb/Core/interface/FWBoolParameter.h"
#include <iostream>

namespace ROOT {
    namespace Experimental {
        class REveProjectionManager;
        class REveElement;
        class REveCalo2D;
        class REveProjectionAxis;
    }
}
class FWRPZViewGeometry;

class FWRPZView : public FW3DView
{
public:
    FWRPZView(std::string vtype);
    virtual ~FWRPZView() override;

    void eventBegin() override;
    void eventEnd() override;
    void importElements(ROOT::Experimental::REveElement *iProjectableChild, float layer, ROOT::Experimental::REveElement *iProjectedParent);
    void importContext(ROOT::Experimental::REveViewContext *m_viewContext) override;
    ROOT::Experimental::REveCaloViz *getEveCalo() const override;

    void showPixelBarrel(bool x) {m_showPixelBarrel.set(x); StampObjProps();}
    void showPixelEndcap(bool x) {m_showPixelEndcap.set(x); StampObjProps();}
    void showTrackerBarrel(bool x) {m_showTrackerBarrel.set(x); StampObjProps();}
    void showTrackerEndcap(bool x) {m_showTrackerEndcap.set(x); StampObjProps();}
    void showRpcEndcap(bool x) {m_showRpcEndcap.set(x); StampObjProps();}
    void showMtdEndcap(bool x) {m_showMtdEndcap.set(x); StampObjProps();}
    void showGEM(bool x) {m_showGEM.set(x); StampObjProps();}
    void showME0(bool x) {m_showME0.set(x); StampObjProps();}
    void showProjectionAxes(bool x) {m_showProjectionAxes.set(x); StampObjProps();}
    void setProjectionAxesFontSize(double x) {m_projectionAxesFontSize.set(x); StampObjProps();}
    // fish eye distortion
    void setFishEyeDistortion(double val) {
        std::cout << "setFishEyeDistortion called with value: " << val << std::endl;
        m_fishEyeDistortion.set(val); 
        doFishEyeDistortion();
        StampObjProps();
    }
    void setFishEyeR(double val) {
        std::cout << "setFishEyeR called with value: " << val << std::endl;
        m_fishEyeR.set(val); 
        doFishEyeDistortion();
        StampObjProps();
    }
    
    int WriteCoreJson(FWJson &j, int rnr_offset) override;
    void setEtaRng(bool includeEndcaps);

    void addTo(FWConfiguration& oConfig) const override;
    void setFrom(const FWConfiguration& iConfig) override;

protected:
    ROOT::Experimental::REveCalo2D *m_calo{nullptr};
    ROOT::Experimental::REveProjectionManager *m_projMgr{nullptr};
    ROOT::Experimental::REveScene *m_axesScene{nullptr};
    ROOT::Experimental::REveProjectionAxis *m_projAxes{nullptr};

private:
    FWRPZView(const FWRPZView &) = delete;                  // stop default
    const FWRPZView &operator=(const FWRPZView &) = delete; // stop default
    FWRPZViewGeometry* m_geometryList{nullptr};

    FWBoolParameter m_shiftOrigin;
    FWDoubleParameter m_fishEyeDistortion;
    FWDoubleParameter m_fishEyeR;

    FWDoubleParameter m_caloDistortion;
    FWDoubleParameter m_muonDistortion;
    FWBoolParameter m_showProjectionAxes;
    FWDoubleParameter m_projectionAxesFontSize;
    FWBoolParameter m_compressMuon;

    FWBoolParameter m_showPixelBarrel;
    FWBoolParameter m_showPixelEndcap;
    FWBoolParameter m_showTrackerBarrel;
    FWBoolParameter m_showTrackerEndcap;
    FWBoolParameter m_showRpcEndcap;
    FWBoolParameter m_showGEM;
    FWBoolParameter m_showME0;
    FWBoolParameter m_showMtdBarrel;
    FWBoolParameter m_showMtdEndcap;

    FWBoolParameter m_includeEndcaps;

    void doPreScaleDistortion();
    void doFishEyeDistortion();
    void doCompression(bool);
    void updateProjectionAxes();

    bool m_geoInitialized{false}; // temporary solution
    // void doShiftOriginToBeamSpot();
};

#endif
