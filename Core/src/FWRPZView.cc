
#include "FireworksWeb/Core/interface/FWRPZView.h"
#include "FireworksWeb/Core/interface/FWGeometry.h"
#include "FireworksWeb/Core/interface/Context.h"
#include "FireworksWeb/Core/interface/FWBeamSpot.h"
#include "FireworksWeb/Core/interface/FWRPZViewGeometry.h"

#include <ROOT/REveManager.hxx>
#include <ROOT/REveProjectionManager.hxx>
#include <ROOT/REveProjectionBases.hxx>
#include <ROOT/REveProjectionAxis.hxx>
#include <ROOT/REveTrans.hxx>
#include <ROOT/REveCalo.hxx>
#include <ROOT/REveGeoShape.hxx>
#include <ROOT/REveScene.hxx>
#include <ROOT/REveViewer.hxx>

#include <TGeoTube.h>

using namespace ROOT::Experimental;


//-------------------------------------------------------------------------------------------------------
FWRPZView::FWRPZView(std::string vtype):
  FW3DView(vtype),
  m_shiftOrigin(this, "Shift origin to beam-spot", false),
  m_fishEyeDistortion(this, "Distortion", 0., 0., 100.),
  m_fishEyeR(this, "FixedRadius", (double)fireworks::Context::caloR1(), 0.0, 150.0),

  m_caloDistortion(this, "Calo compression", 1.0, 0.01, 10.),
  m_muonDistortion(this, "Muon compression", 0.2, 0.01, 10.),
  m_showProjectionAxes(this, "Show projection axis", true),
  m_projectionAxesFontSize(this, "Projection axis font size", 0.013, 0.001, 0.05),
  m_compressMuon(this, "Compress detectors", false),
  m_showPixelBarrel(this, "Show Pixel Barrel", false),
  m_showPixelEndcap(this, "Show Pixel Endcap", false),
  m_showTrackerBarrel(this, "Show Tracker Barrel", false),
  m_showTrackerEndcap(this, "Show Tracker Endcap", false),
  m_showRpcEndcap(this, "Show RPC Endcap", false),
  m_showGEM(this, "Show GEM", false),
  m_showME0(this, "Show ME0", false),
  m_includeEndcaps(this, "Include Endcaps", true)
{
  viewer()->SetCameraType(REveViewer::kCameraOrthoXOY);

  REveProjection::EPType_e projType = (vtype == "RhoZ") ? REveProjection::kPT_RhoZ : REveProjection::kPT_RPhi;
  m_projMgr = new REveProjectionManager(projType);
  m_projMgr->IncDenyDestroy();
  m_projMgr->SetImportEmpty(kTRUE);

  if (projType == REveProjection::kPT_RPhi) {
    m_projMgr->GetProjection()->AddPreScaleEntry(0, fireworks::Context::caloR1(), 1.0);
    m_projMgr->GetProjection()->AddPreScaleEntry(0, 300, 0.6);
  } else {
    m_projMgr->GetProjection()->AddPreScaleEntry(0, fireworks::Context::caloR1(), 1.0);
    m_projMgr->GetProjection()->AddPreScaleEntry(1, 310, 1.0);
    m_projMgr->GetProjection()->AddPreScaleEntry(0, 370, 0.6);
    m_projMgr->GetProjection()->AddPreScaleEntry(1, 580, 0.4);
  }

  // projection axes, drawn in an overlay scene in front of the geometry
  m_axesScene = gEve->SpawnNewScene(Form("AxesScene %s", vtype.c_str()));
  m_axesScene->SetIsOverlay(true);
  viewer()->AddScene(m_axesScene);

  m_projAxes = new REveProjectionAxis(m_projMgr, Form("%s Axes", vtype.c_str()));
  m_projAxes->SetFont("LiberationSerif-Regular");
  m_projAxes->SetFontSize(m_projectionAxesFontSize.value());
  // gray instead of the viewer foreground, less glaring on a black background
  m_projAxes->SetUseFgColor(false);
  m_projAxes->SetTextColor(kGray + 2);
  m_projAxes->SetLineColor(kGray + 2);
  m_projAxes->SetRnrSelf(m_showProjectionAxes.value());
  m_axesScene->AddElement(m_projAxes);

  m_showProjectionAxes.changed_.connect([this](bool x) { m_projAxes->SetRnrSelf(x); });
  m_projectionAxesFontSize.changed_.connect([this](double x) { m_projAxes->SetFontSize(x); });

  // doCompression(true); // signal should be connected with m_compressMuon
  doFishEyeDistortion();
}

FWRPZView::~FWRPZView(){}

void FWRPZView::eventBegin()
{
  FWEveView::eventBegin();
  auto bs = context()->getBeamSpot();
  REveVector c(bs->x0(), bs->y0(), bs->z0());
  m_projMgr->GetProjection()->SetCenter(c);


  // HACK!!! temporary solution, geometry can be initialized after file load
  // windows at the moment are created before oarse of cofiguration
  if (!m_geoInitialized)
  {
    auto odepth = m_projMgr->GetCurrentDepth();
    m_projMgr->SetCurrentDepth(-20);

    REveElement* sg = m_geometryList->initStdGeoElements(viewType());

  REveProjected* proj = *m_geometryList->RefProjecteds().begin();
  proj->GetManager()->SubImportElements(sg, proj->GetProjectedAsElement());

    //REveElement *p = m_projMgr->ImportElements(m_geometryList);
    //geoScene()->AddElement(p);

    m_projMgr->SetCurrentDepth(odepth);
    m_geoInitialized = true;
    updateProjectionAxes();
  }
}

void
FWRPZView::eventEnd() {
  FW3DView::eventEnd();
  // projected extent can change with event content
  updateProjectionAxes();
}

void FWRPZView::updateProjectionAxes()
{
  if (m_projAxes)
    m_projAxes->UpdateTicks();
}

void 
FWRPZView::importElements(REveElement* iChildren, float layer, REveElement *iProjectedParent)
{
  m_projMgr->SetCurrentDepth(layer);
  // m_projMgr->SetCurrentDepth(frontDepth);
  // frontDepth += 0.1f;
  m_projMgr->ImportElements(iChildren, iProjectedParent);
}


void
FWRPZView::importContext(ROOT::Experimental::REveViewContext *)
{
  auto ctx = context();
  // calo
  REveCaloData *data = ctx->getCaloData();
  REveCalo3D *calo = new REveCalo3D(data);
  calo->SetName("calo barrel");

  //calo->SetFrameTransparency(80);
  //calo->SetAutoRange(false);
  //calo->SetScaleAbs(true);
  m_calo = static_cast<REveCalo2D *>(m_projMgr->ImportElements(calo, eventScene()));
  m_calo->SetScaleAbs(true);
  m_calo->SetAutoRange(false);
  m_calo->SetBarrelRadius(ctx->caloR1(false));
  m_calo->SetEndCapPos(ctx->caloZ1(false));

  // this is an import of an empty container
  // this will change as the view configuration is part of FWConfiguration
  m_geometryList = new FWRPZViewGeometry(*ctx);
  m_geometryList->IncDenyDestroy();
  //ROOT::Experimental::gEve->GetGlobalScene()->AddElement(m_geometryList);
  m_projMgr->ImportElements(m_geometryList, geoScene());

  m_showPixelBarrel.changed_.connect(
      std::bind(&FWRPZViewGeometry::showPixelBarrel, m_geometryList, std::placeholders::_1));
  m_showPixelEndcap.changed_.connect(
      std::bind(&FWRPZViewGeometry::showPixelEndcap, m_geometryList, std::placeholders::_1));
  m_showTrackerBarrel.changed_.connect(
      std::bind(&FWRPZViewGeometry::showTrackerBarrel, m_geometryList, std::placeholders::_1));
  m_showTrackerEndcap.changed_.connect(
      std::bind(&FWRPZViewGeometry::showTrackerEndcap, m_geometryList, std::placeholders::_1));
  m_showRpcEndcap.changed_.connect(std::bind(&FWRPZViewGeometry::showRpcEndcap, m_geometryList, std::placeholders::_1));
  m_showGEM.changed_.connect(std::bind(&FWRPZViewGeometry::showGEM, m_geometryList, std::placeholders::_1));
  m_showME0.changed_.connect(std::bind(&FWRPZViewGeometry::showME0, m_geometryList, std::placeholders::_1));
  m_showMtdBarrel.changed_.connect(std::bind(&FWRPZViewGeometry::showMtdBarrel, m_geometryList, std::placeholders::_1));
  m_showMtdEndcap.changed_.connect(std::bind(&FWRPZViewGeometry::showMtdEndcap, m_geometryList, std::placeholders::_1));

  // Add fisheye distortion connections:
  m_fishEyeDistortion.changed_.connect(std::bind(&FWRPZView::doFishEyeDistortion, this));
  m_fishEyeR.changed_.connect(std::bind(&FWRPZView::doFishEyeDistortion, this));
  // doFishEyeDistortion();
}

REveCaloViz *
FWRPZView::getEveCalo() const
{
  return dynamic_cast<REveCaloViz*>(m_calo);
}

void FWRPZView::doFishEyeDistortion() {
  static const float s_distortF = 0.001;

  REveProjection* p = m_projMgr->GetProjection();
  if (p->GetDistortion() != m_fishEyeDistortion.value() * s_distortF)
    p->SetDistortion(m_fishEyeDistortion.value() * s_distortF);
  if (p->GetFixR() != m_fishEyeR.value())
    p->SetFixR(m_fishEyeR.value());

    // force an update
  m_projMgr->ProjectChildren();
  // tick positions depend on the distortion
  updateProjectionAxes();
}

void FWRPZView::doPreScaleDistortion() {
  if (m_projMgr->GetProjection()->GetType() == REveProjection::kPT_RPhi)
  {
    m_projMgr->GetProjection()->ChangePreScaleEntry(0, 1, m_caloDistortion.value());
    m_projMgr->GetProjection()->ChangePreScaleEntry(0, 2, m_muonDistortion.value());
  } else {
    m_projMgr->GetProjection()->ChangePreScaleEntry(0, 1, m_caloDistortion.value());
    m_projMgr->GetProjection()->ChangePreScaleEntry(0, 2, m_muonDistortion.value());
    m_projMgr->GetProjection()->ChangePreScaleEntry(1, 1, m_caloDistortion.value());
    m_projMgr->GetProjection()->ChangePreScaleEntry(1, 2, m_muonDistortion.value());
  }
  m_projMgr->UpdateName();
}

void FWRPZView::doCompression(bool flag) {
  m_projMgr->GetProjection()->SetUsePreScale(flag);
}


void FWRPZView::setEtaRng(bool x)
{
  if (m_viewType == "RPhi") {
    m_includeEndcaps.set(x);
    double eta_range = fireworks::Context::caloMaxEta();
    if (!m_includeEndcaps.value())
    eta_range = fireworks::Context::caloTransEta();
    
    m_calo->SetEta(-eta_range, eta_range);
    FWEveView::setupEnergyScale();
  }
}

int FWRPZView::WriteCoreJson(nlohmann::json &j, int rnr_offset)
{
  int ret = REveElement::WriteCoreJson(j, rnr_offset);
  j["eveViewId"] = viewer()->GetElementId();

  j["pixelBarrel"] = (bool)m_showPixelBarrel.value();
  j["pixelEndcap"] = (bool)m_showPixelEndcap.value();
  j["trackerBarrel"] = (bool)m_showTrackerBarrel.value();
  j["trackerEndcap"] = (bool)m_showTrackerEndcap.value();
  j["rpcEndcap"] = (bool)m_showRpcEndcap.value();
  j["gem"] = (bool)m_showGEM.value();
  j["projectionAxes"] = (bool)m_showProjectionAxes.value();
  j["projectionAxesFontSize"] = (double)m_projectionAxesFontSize.value();
  j["me0"] = (bool)m_showME0.value();
  j["rpcMtdcap"] = (bool)m_showMtdEndcap.value();
  j["showEventLabel"] = (bool)m_showEventLabel.value();
// std::cout << "FW3DView " << j.dump(3) << "\n";
  j["includeEndcaps"] = (bool)m_includeEndcaps.value();

  // Add fisheye distortion parameters:
  j["fishEyeDistortion"] = (double)m_fishEyeDistortion.value();
  j["fishEyeR"] = (double)m_fishEyeR.value();
  return ret;
}

// Add these methods to save view config 

void FWRPZView::setFrom(const FWConfiguration& iConfig) {
   // Call base class
   FWEveView::setFrom(iConfig);
   
   const FWConfiguration::KeyValues* keyValues = iConfig.keyValues();
   if (!keyValues) return;
   
   // Restore view-specific settings
   for (const auto& kv : *keyValues) {
      const std::string& key = kv.first;
      const std::string& value = kv.second.value();
      
      if (key == "ShiftOrigin") {
         m_shiftOrigin.set(value == "1" || value == "true");
      } else if (key == "FishEyeDistortion") {
         m_fishEyeDistortion.set(std::stod(value));
      } else if (key == "FishEyeR") {
         m_fishEyeR.set(std::stod(value));
      } else if (key == "CaloDistortion") {
         m_caloDistortion.set(std::stod(value));
      } else if (key == "MuonDistortion") {
         m_muonDistortion.set(std::stod(value));
      } else if (key == "CompressMuon") {
         m_compressMuon.set(value == "1" || value == "true");
      } else if (key == "ShowPixelBarrel") {
         m_showPixelBarrel.set(value == "1" || value == "true");
      } else if (key == "ShowPixelEndcap") {
         m_showPixelEndcap.set(value == "1" || value == "true");
      } else if (key == "ShowTrackerBarrel") {
         m_showTrackerBarrel.set(value == "1" || value == "true");
      } else if (key == "ShowTrackerEndcap") {
         m_showTrackerEndcap.set(value == "1" || value == "true");
      } else if (key == "ShowRpcEndcap") {
         m_showRpcEndcap.set(value == "1" || value == "true");
      } else if (key == "ShowGEM") {
         m_showGEM.set(value == "1" || value == "true");
      } else if (key == "ShowME0") {
         m_showME0.set(value == "1" || value == "true");
      } else if (key == "IncludeEndcaps") {
         m_includeEndcaps.set(value == "1" || value == "true");
      } else if (key == "ShowProjectionAxes") {
         m_showProjectionAxes.set(value == "1" || value == "true");
      } else if (key == "ProjectionAxesFontSize") {
         m_projectionAxesFontSize.set(std::stod(value));
      } else if (key == "ShowEventLabel") {
         m_showEventLabel.set(value == "1" || value == "true");
      }
   }
}

void FWRPZView::addTo(FWConfiguration& oConfig) const {
   // Call base class
   FWEveView::addTo(oConfig);
   
   // Save view-specific settings
   oConfig.addKeyValue("ShiftOrigin", FWConfiguration(m_shiftOrigin.value() ? "1" : "0"));
   oConfig.addKeyValue("FishEyeDistortion", FWConfiguration(std::to_string(m_fishEyeDistortion.value())));
   oConfig.addKeyValue("FishEyeR", FWConfiguration(std::to_string(m_fishEyeR.value())));
   oConfig.addKeyValue("CaloDistortion", FWConfiguration(std::to_string(m_caloDistortion.value())));
   oConfig.addKeyValue("MuonDistortion", FWConfiguration(std::to_string(m_muonDistortion.value())));
   oConfig.addKeyValue("CompressMuon", FWConfiguration(m_compressMuon.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowPixelBarrel", FWConfiguration(m_showPixelBarrel.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowPixelEndcap", FWConfiguration(m_showPixelEndcap.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowTrackerBarrel", FWConfiguration(m_showTrackerBarrel.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowTrackerEndcap", FWConfiguration(m_showTrackerEndcap.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowRpcEndcap", FWConfiguration(m_showRpcEndcap.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowGEM", FWConfiguration(m_showGEM.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowME0", FWConfiguration(m_showME0.value() ? "1" : "0"));
   oConfig.addKeyValue("IncludeEndcaps", FWConfiguration(m_includeEndcaps.value() ? "1" : "0"));
   oConfig.addKeyValue("ShowProjectionAxes", FWConfiguration(m_showProjectionAxes.value() ? "1" : "0"));
   oConfig.addKeyValue("ProjectionAxesFontSize", FWConfiguration(std::to_string(m_projectionAxesFontSize.value())));
   oConfig.addKeyValue("ShowEventLabel", FWConfiguration(m_showEventLabel.value() ? "1" : "0"));
}
