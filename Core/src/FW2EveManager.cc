
#include "FireworksWeb/Core/interface/FW2EveManager.h"

#include <algorithm>
#include <map>

#include "TRandom.h"
#include <ROOT/REveManager.hxx>
#include <ROOT/REveTableProxyBuilder.hxx>
#include <ROOT/REveTableInfo.hxx>
#include <ROOT/REveCalo.hxx>
#include <ROOT/REveDataProxyBuilderBase.hxx>
#include <ROOT/REveScene.hxx>
#include <ROOT/REveSelection.hxx>
#include <ROOT/REveViewer.hxx>
#include <ROOT/REveWindowManager.hxx>
#include "ROOT/REveViewContext.hxx"


#include "FireworksWeb/Core/interface/FWSimpleRepresentationChecker.h"
#include "FireworksWeb/Core/interface/FWEDProductRepresentationChecker.h"
#include "FireworksWeb/Core/interface/FWProxyBuilderFactory.h"
#include "FWCore/PluginManager/interface/PluginFactory.h"
#include "FWCore/Utilities/interface/Exception.h"
#include "FireworksWeb/Core/interface/FWColorManager.h"
#include "FireworksWeb/Core/interface/FWViewManager.h"
#include "FireworksWeb/Core/interface/FW2GUI.h"

#include "FireworksWeb/Core/interface/FWEveView.h"
#include "FireworksWeb/Core/interface/FWRPZView.h"
#include "FireworksWeb/Core/interface/FWWebGeoTableView.h"
#include "FireworksWeb/Core/interface/FWWebGeoOverlapTableView.h"
#include "FireworksWeb/Core/interface/FWTableViewManager.h"
#include "FireworksWeb/Core/interface/Context.h"
#include "FireworksWeb/Core/interface/fwLog.h"
#include "FireworksWeb/Core/interface/FWWebEventItem.h"
#include "FireworksWeb/Core/interface/FWGeometry.h"
#include "FireworksWeb/Core/interface/FWViewEnergyScale.h"


using namespace ROOT::Experimental;

FW2EveManager::FW2EveManager(FWTableViewManager* iTableMng):
   m_tableManager(iTableMng)
{
   m_viewContext = new REveViewContext();
   m_viewContext->SetTableViewInfo(m_tableManager->getTableInfo());
   //  initTypeToBuilder();
   //createScenesAndViews();
}
//______________________________________________________________________________
void FW2EveManager::initTypeToBuilder()
{
    std::set<std::string> builders;
    // AMT why check for polugins intwo different ways
    {
       std::vector<edmplugin::PluginInfo> available = FWProxyBuilderFactory::get()->available();
        for(auto& it : available) {
          builders.insert(it.name_);
       }
    }
    {
       std::vector<edmplugin::PluginInfo> available = edmplugin::PluginManager::get()->categoryToInfos().find(FWProxyBuilderFactory::get()->category())->second;
       for(auto& it : available) {
          builders.insert(it.name_);
       }
    }   
   
   for(std::set<std::string>::iterator it = builders.begin(), itEnd=builders.end();
       it!=itEnd;
       ++it) {
      std::string::size_type first = it->find_first_of('@')+1;
      std::string purpose = it->substr(first,it->find_last_of('@')-first);
      
      //first = it->find_last_of('@')+1;
      // std::string view_str =  it->substr(first,it->find_last_of('#')-first);
      // int viewTypes = atoi(view_str.c_str());
      std::string fullName = *it;
      // printf("register builde purpose: %s fullName %s \n", purpose.c_str(), fullName.c_str());
      m_typeToBuilder[purpose].push_back(BuilderInfo(fullName));
   }
}
//______________________________________________________________________________
void FW2EveManager::createScenesAndViews(std::string& s)
{
   // disable default view
   gEve->GetViewers()->FirstChild()->SetRnrSelf(false);
   ((REveViewer*)(gEve->GetViewers()->FirstChild()))->SetMandatory(false);

   // CaloData in the default scene is streamed
   gEve->GetGlobalScene()->SetMandatory(true);
   
   if (s.empty())
      s = "3D:RPhi:RhoZ:Lego:Table:TriggerTable";

   if (s.back() != ':')
      s.push_back(':');

   
   REveElement* gui = ROOT::Experimental::gEve->GetWorld()->LastChild();
   size_t pos = 0;
   while ((pos = s.find(':')) != std::string::npos) {
      std::string viewType = s.substr(0, pos);

      s.erase(0, pos + 1);

      FWEveView* view = nullptr;


      if (viewType == "3D") {
         view = new FW3DView(viewType);
      } 
      else if (viewType == "RPhi") {
         view = new FWRPZView(viewType);
      } 
      else if (viewType == "RhoZ") {
          view = new FWRPZView(viewType);
      }
      else if (viewType == "Lego") {
         view = new FWLegoView(viewType);
         view->viewer()->SetMandatory(false);
      }
      else if (viewType == "Table") {
         view = new FWWebTableView(viewType);
      }
      else if (viewType == "TriggerTable") {
         view = new FWWebTriggerTableView(viewType);
         view->viewer()->SetMandatory(false);
      }
      else if (viewType == "GeoTable") {
         view = new FWWebGeoTableView("GeoTable");
         view->viewer()->SetMandatory(true);
      }
      else if (viewType == "OverlapTable") {
         view = new FWWebGeoOverlapTableView(viewType);
         view->viewer()->SetMandatory(true);
      }
      else {
         std::cerr << "Invalid view type\n";
         continue;
      }

      gui->AddElement(view); // add fwview for streaming of configuration
      m_views.push_back(view);
      view->importContext(m_viewContext);
   }

   createDefaultLayout();
}

//______________________________________________________________________________
void FW2EveManager::createDefaultLayout()
{
   // Views that are not mandatory get their place too, client shows them once
   // they are subscribed.
   REveWindowManager *wm = gEve->GetWindowManager();
   wm->ResetLayout();
   if (m_views.empty())
      return;

   REveWindowPack *main = wm->GetMainPack();

   // 2x2 grid: RhoZ and RPhi on top, 3D and Table below, other views in a row under them
   const std::vector<std::vector<std::string>> grid = {{"RhoZ", "RPhi"}, {"3D", "Table"}};
   std::map<std::string, FWEveView *> byType;
   for (auto *v : m_views)
      byType.emplace(v->viewType(), v);
   bool haveGrid = true;
   for (auto &row : grid)
      for (auto &t : row)
         haveGrid = haveGrid && byType.count(t);

   if (haveGrid) {
      main->SetVertical();
      std::vector<REveViewer *> placed;
      for (auto &row : grid) {
         REveWindowPack *pack = main->NewHorizontalPack();
         for (auto &t : row) {
            pack->AddViewer(byType[t]->viewer());
            placed.push_back(byType[t]->viewer());
         }
      }
      REveWindowPack *rest = nullptr;
      for (auto *v : m_views) {
         if (std::find(placed.begin(), placed.end(), v->viewer()) != placed.end())
            continue;
         if (!rest)
            rest = main->NewHorizontalPack();
         rest->AddViewer(v->viewer());
      }
      return;
   }

   // otherwise first view on the left, the rest stacked on the right
   main->AddViewer(m_views.front()->viewer(), 3);
   if (m_views.size() > 1) {
      REveWindowPack *column = main->NewVerticalPack(1);
      for (auto it = m_views.begin() + 1; it != m_views.end(); ++it)
         column->AddViewer((*it)->viewer());
   }
}

//______________________________________________________________________________
void FW2EveManager::newItem(FWWebEventItem *iItem)
{
   try
   {
      auto collection = iItem;//->getCollection();
      TypeToBuilder::iterator itFind = m_typeToBuilder.find(iItem->purpose());

      if (itFind != m_typeToBuilder.end())
      {
         std::vector<BuilderInfo> &blist = itFind->second;
         std::string bType;
         bool bIsSimple;
         for (size_t bii = 0, bie = blist.size(); bii != bie; ++bii)
         {
            // 1.
            BuilderInfo &info = blist[bii];
            info.classType(bType, bIsSimple);

            if (bIsSimple)
            {
               unsigned int distance = 1;
               edm::TypeWithDict modelType(*(iItem->modelType()->GetTypeInfo()));
               if (!FWSimpleRepresentationChecker::inheritsFrom(modelType, bType, distance))
               {
                  // printf("PB does not matche itemType (%s) !!! EDproduct %s %s\n", info.m_name.c_str(), iItem->modelType()->GetTypeInfo()->name(), bType.c_str() );
                  continue;
               }
            }
            else
            {
               std::string itype = iItem->type()->GetTypeInfo()->name();
               if (itype != bType)
               {
                  // printf("PB does not match modeType (%s)!!! EDproduct %s %s\n", info.m_name.c_str(), itype.c_str(), bType.c_str() );
                  continue;
               }
            }

            std::string builderName = info.m_name;
            std::shared_ptr<FWProxyBuilderBase> builder;

            try
            {
               auto builder = FWProxyBuilderFactory::get()->create(builderName);
               addGraphicalProxyBuilder(collection, builder.release());
            }
            catch (std::exception &exc)
            {
               fwLog(fwlog::kWarning)
                  << "FWEveViewManager::newItem ignoring the following exception (probably edmplugincache mismatch):"
                  << std::endl
                  << exc.what();
            }
            if (!builder)
               continue;
         }
      }

      // don't need a plugin for table view
      addTableProxyBuilder(collection);

      // tooltips
      auto tableInfo = m_viewContext->GetTableViewInfo();
      auto tableEntries = tableInfo->RefTableEntries(collection->GetItemClass()->GetName());
      int N = TMath::Min(int(tableEntries.size()), 3);
      for (int t = 0; t < N; t++)
      {
         auto te = tableEntries[t];
         collection->GetItemList()->AddTooltipExpression(te.fName, te.fExpression, false);
         // same number of decimals as in the Table view, also used by the Summary table
         collection->GetItemList()->RefToolTipExpressions().back()->fTooltipFunction.SetPrecision(te.fPrecision);
      }

      // connect to signals
      collection->GetItemList()->SetFillImpliedSelectedDelegate([&](REveDataItemList *collection, REveElement::Set_t &impSelSet, const std::set<int> &sec_idcs)
                                                                { this->FillImpliedSelected(collection, impSelSet, sec_idcs); });
      collection->GetItemList()->SetItemsChangeDelegate([&](REveDataItemList *collection, const REveDataCollection::Ids_t &ids)
                                                        { this->modelChanged(collection, ids); });
   }
   catch (const cms::Exception &iE)
   {
      std::cout << iE << std::endl;
   }
}

//______________________________________________________________________________
void FW2EveManager::addTableProxyBuilder(REveDataCollection *collection)
{
   static std::string dc = "testEmpty";

   auto tableInfo = m_viewContext->GetTableViewInfo();
   auto tableBuilder = new REveTableProxyBuilder();
   tableBuilder->SetHaveAWindow(true);
   tableBuilder->SetCollection(collection);
   REveElement *tablep = tableBuilder->CreateProduct("table-type", m_viewContext);

   tableInfo->AddDelegate([=]() { tableBuilder->ConfigChanged(); });

   bool buildTable = false;
   if (dc.empty() || (m_tableManager->getDisplayedCollection().compare(collection->GetName()) == 0))
   {
      dc = collection->GetName();
      tableInfo->SetDisplayedCollection(collection->GetElementId());
      buildTable = true;
   }

   for (auto &ev : m_views)
   {
      if (ev->viewType() == "Table")
      {
         ev->eventScene()->AddElement(tablep);
         if (buildTable)
         {
            m_tableManager->checkExpressionsForType(collection->GetItemClass());
            tableBuilder->Build();
         }
      }
   }

   m_builders.push_back(tableBuilder);
}

//______________________________________________________________________________
void FW2EveManager::addGraphicalProxyBuilder(REveDataCollection *collection, REveDataProxyBuilderBase *builder)
{
   builder->SetCollection(collection);
   builder->SetHaveAWindow(true);

   static float depth = 1.0f;

   REveElement *singleProduct = nullptr;
   if (builder->HaveSingleProduct())
       singleProduct = builder->CreateProduct("3D", m_viewContext);

   for (auto &ev : m_views)
   {
      // disable default view
      if (!ev->viewer()->GetRnrSelf())
        continue;

      if (ev->viewType() == "Table" ||ev->viewType() == "TriggerTable" ||ev->viewType() == "GeoTable" || ev->viewType() == "OverlapTable" || ev->viewType() == "Lego")
      {
         continue;
      }

      if (ev->viewType() == "3D")
      {
         if (builder->HaveSingleProduct())
         {
            ev->eventScene()->AddElement(singleProduct);
         }
         else
         {
            auto perViewProduct = builder->CreateProduct(ev->viewType(), m_viewContext);
            ev->eventScene()->AddElement(perViewProduct);
         }
      }
      else
      {
         FWRPZView *rpzv = dynamic_cast<FWRPZView *>(ev);
         if (builder->HaveSingleProduct())
         {
            rpzv->importElements(singleProduct, depth, rpzv->eventScene());
         }
         else
         {
            auto perViewProd = builder->CreateProduct(ev->viewType(), m_viewContext);
            rpzv->importElements(perViewProd, depth, rpzv->eventScene());
         }
      }
   }
   m_builders.push_back(builder);
   builder->Build();
}

//______________________________________________________________________________
void FW2EveManager::itemConfigChanged(FWWebEventItem *fwi)
{
   for (auto proxy : m_builders)
   {
      if (proxy->Collection()->GetItemList() == fwi->GetItemList())
      {
         proxy->Build();
         return;
      }
   }
}

//______________________________________________________________________________
void FW2EveManager::beginEvent()
{
   m_acceptChanges=false;
   fireworks::Context::getInstance()->resetMaxEtAndEnergy();

   gEve->GetSelection()->ClearSelection();
   gEve->GetHighlight()->ClearSelection();

   for (auto &ev : m_views)
      ev->eventBegin();
}

//______________________________________________________________________________
void FW2EveManager::endEvent()
{
   for ( auto &i : m_builders) {
      i->Build();
   }

   for (auto &ev : m_views)
      ev->eventEnd();

   for (auto proxy : m_builders)
      proxy->ScaleChanged();

   m_acceptChanges = true;
}

//______________________________________________________________________________
void FW2EveManager::globalEnergyScaleChanged()
{
   //ROOT::Experimental::REveManager::ChangeGuard ch;
   printf("Eve Manger SCALE changed\n");
   for (auto &ev : m_views)
      ev->setupEnergyScale();

   for (auto proxy : m_builders)
      proxy->ScaleChanged();

   fireworks::Context::getInstance()->energyScale()->StampObjProps();
}

void FW2EveManager::globalBackgroundChanged(bool x)
{
   auto cm = fireworks::Context::getInstance()->colorManager();
   // printf("color index ....is dark  %d \n", x);
   cm->setBackgroundColorIndex( x ? FWColorManager::BackgroundColorIndex::kBlackIndex: FWColorManager::BackgroundColorIndex::kWhiteIndex);

   for (auto &ev : m_views)
      ev->bgChanged(cm->background());
}
//______________________________________________________________________________
void FW2EveManager::modelChanged(REveDataItemList* itemList, const REveDataCollection::Ids_t& ids)
{
   if (!m_acceptChanges)
      return;
   
   try {
      for (auto proxy : m_builders) {
         if (proxy->Collection()->GetItemList() == itemList) {
            // printf("Model changes check proxy %s: %lu \n", proxy->Collection()->GetCName(), ids.size());
            proxy->ModelChanges(ids);
         }
      }
   }
   catch (std::exception &e)
   {
       fwLog(fwlog::kError) << "FW2EveManager::modelChanged exception " << e.what() << "\n";
   }
}

//______________________________________________________________________________
void FW2EveManager::FillImpliedSelected(REveDataItemList *itemList, REveElement::Set_t &impSelSet, const std::set<int>& sec_idcs)
{
   if (!m_acceptChanges)
      return;

   for (auto &proxy : m_builders)
   {
      if (proxy->Collection()->GetItemList() == itemList)
      {
         proxy->FillImpliedSelected(impSelSet, sec_idcs);
      }
   }
}

//______________________________________________________________________________
void FW2EveManager::BuilderInfo::classType(std::string &typeName, bool &simple) const
{
   const std::string kSimple("simple#");
   simple = (m_name.substr(0, kSimple.size()) == kSimple);
   if (simple)
   {
      typeName = m_name.substr(kSimple.size(), m_name.find_first_of('@') - kSimple.size());
   }
   else
   {
      typeName = m_name.substr(0, m_name.find_first_of('@'));
   }
}
//______________________________________________________________________________
FWTypeToRepresentations
FW2EveManager::supportedTypesAndRepresentations() const
{
   FWTypeToRepresentations returnValue;
   for (TypeToBuilder::const_iterator it = m_typeToBuilder.begin(), itEnd = m_typeToBuilder.end();
        it != itEnd;
        ++it)
   {
      std::vector<BuilderInfo> blist = it->second;
      for (size_t bii = 0, bie = blist.size(); bii != bie; ++bii)
      {
         BuilderInfo &info = blist[bii];
         std::string name;
         bool representsSubPart = false;
         unsigned int bitPackedViews = 0;
         bool FFOnly = false;
         bool isSimple = true;
         info.classType(name, isSimple);
         // std::cout << "supportedTypesAndRepresentations class type " << name << "!!!!!! \n";

         if (isSimple)
         {
            returnValue.add(std::make_shared<FWSimpleRepresentationChecker>(name, it->first, bitPackedViews, representsSubPart, FFOnly));
         }
         else
         {
            representsSubPart = true;
            returnValue.add(std::make_shared<FWEDProductRepresentationChecker>(name, it->first, bitPackedViews, representsSubPart, FFOnly));
         }
      }
   }

   return returnValue;
}
