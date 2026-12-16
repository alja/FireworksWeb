
#include <iostream>

#include "Rtypes.h"
#include "TMath.h"
#include "TColor.h"
#include "TROOT.h"
#include "FireworksWeb/Core/interface/FWColorManager.h"
#include "FireworksWeb/Core/interface/FWEveView.h"
#include "FireworksWeb/Core/interface/FWViewEnergyScale.h"
#include "FireworksWeb/Core/interface/Context.h"
#include "FireworksWeb/Core/interface/FWParameterBase.h"
#include "FireworksWeb/Core/interface/FWConfiguration.h"
 
#include "TBase64.h"
#include "ROOT/REveScene.hxx"
#include "ROOT/REveManager.hxx"

#include "nlohmann/json.hpp"
FWViewEnergyScale::FWViewEnergyScale(std::string name, int version):

      m_scaleMode(this, "ScaleMode", 1l, 1l, 2l),
      m_fixedValToHeight(this, "EnergyToLength [GeV/m]", 50.0, 1.0, 1000.0),
      m_maxTowerHeight(this, "MaximumLength [m]", 3.0, 0.01, 30.0),
      m_plotEt(this, "PlotEt", true),
     // m_drawBarrel(this, "DrawBarrel", false),
      m_blackBg(this, "BlackBg", true), // black background and dark theme, unless the configuration turns it off

      m_name(name),
      m_scaleFactor3D(1.f),
      m_scaleFactorLego(0.05f)
{
      SetName("EnergyScale");
}

FWViewEnergyScale::~FWViewEnergyScale() {}

//________________________________________________________

// void FWViewEnergyScale::scaleParameterChanged() const { m_plotEt.changed_.emit(); }

float FWViewEnergyScale::calculateScaleFactor(float iMaxVal, bool isLego) const {
  // check if in combined mode
  int mode = m_scaleMode.value();
  if (mode == kCombinedScale) {
    mode = (m_maxTowerHeight.value() > 100 * iMaxVal / m_fixedValToHeight.value()) ? kFixedScale : kAutoScale;
    // printf("COMBINED  \n");
  }
  // get converison

  if (mode == kFixedScale) {
    //  printf("fixed mode %f \n",m_fixedValToHeight.);
    // apply default constructor height
    float length = isLego ? TMath::Pi() : 100;
    return length / m_fixedValToHeight.value();
  } else {
    float length = isLego ? TMath::Pi() : (100 * m_maxTowerHeight.value());
    // printf("[%d] length %f max %f  \n", isLego, length, iMaxVal);
    return length / iMaxVal;
  }
}

void FWViewEnergyScale::updateScaleFactors(float iMaxVal) {
  m_scaleFactor3D = calculateScaleFactor(iMaxVal, false);
  m_scaleFactorLego = calculateScaleFactor(iMaxVal, true);
}

int FWViewEnergyScale::WriteCoreJson(nlohmann::json &j, int rnr_offset)
{
  int ret = REveElement::WriteCoreJson(j, rnr_offset);

  j["plotEt"] = m_plotEt.value();
  j["mode"] = std::to_string(m_scaleMode.value());
  j["maxH"] = (float)m_maxTowerHeight.value();
  j["valToH"] = (float)m_fixedValToHeight.value();
  j["valToH"] = (float)m_fixedValToHeight.value();

  j["blackBg"] = (bool)m_blackBg.value();

  // The Fireworks palette (FWColorManager::initialize()): ROOT colors whose RGB follow the background. The browser
  // knows only the standard ROOT colors, so the GUI defines these from here (ui5/FwPalette.js).
  if (FWColorManager *cm = fireworks::Context::getInstance()->colorManager()) {
    std::vector<std::string> palette;
    auto c8 = [](float x) { return std::to_string(std::lround(std::clamp(x, 0.f, 1.f) * 255)); };
    for (int i = cm->offsetOfLimitedColors(); i < cm->borderOfLimitedColors(); ++i) {
      float r = 0, g = 0, b = 0;
      if (TColor *c = gROOT->GetColor(i))
        c->GetRGB(r, g, b);
      palette.push_back("rgb(" + c8(r) + "," + c8(g) + "," + c8(b) + ")");
    }
    j["paletteStart"] = cm->offsetOfLimitedColors();
    j["palette"] = palette;
  }
  j["UT_PostStream"]= "UT_refresh_common_pref";

  return ret;
}

void FWViewEnergyScale::ScaleChanged(const char *arg)
{
  using namespace nlohmann;
  std::string msg(TBase64::Decode(arg).Data());
  json j = json::parse(msg);
  try
  {
    m_plotEt.set(j["plotEt"]);
    std::string sm = j["mode"];
    m_scaleMode.set(FWViewEnergyScale::EScaleMode(atoi(sm.c_str())));
    m_maxTowerHeight.set(j["maxH"]);
    m_fixedValToHeight.set(j["valToH"]);
    //parameterChanged_.emit();
  //  m_plotEt.changed_.emit();
  }
  catch (std::exception &e)
  {
    std::cout << "Exception in FWViewEnergyScale::ScaleChange " << e.what() << std::endl;
  }
}

void FWViewEnergyScale::ChangeBackground(bool x)
{
  m_blackBg.set(x);
  StampObjProps();
}

/*
void FWViewEnergyScale::setDrawBarrel(bool x)
{
   REveElement* s = ROOT::Experimental::gEve->GetScenes()->FindChild("GeoScene 3D");
   if (s) {
     REveElement* b = s->FindChild("Barrel 1");
     if (!b) {
        std::cout << "WViewEnergyScale::setDrawBarrel can't find barrel element\n";
        return;
     }
     b->SetRnrSelf(x);
     b->StampObjProps();
   }

   m_drawBarrel.set(x);
}*/

void FWViewEnergyScale::addTo(FWConfiguration &oTo) const
{
  FWConfigurableParameterizable::addTo(oTo);
}

void FWViewEnergyScale::setFrom(const FWConfiguration& iFrom) {
  for (const_iterator it = begin(), itEnd = end(); it != itEnd; ++it) {
    (*it)->setFrom(iFrom);
  }
  StampObjProps();
  //if (!m_drawBarrel.value())
  //  setDrawBarrel(m_drawBarrel.value());
}
