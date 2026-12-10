import { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAppSelector, useAppDispatch } from '@/app/hooks';
import { logout } from '@/features/auth/authSlice';
import Layout from '@/components/layout/Layout';
import AppLoader from '@/components/ui/AppLoader';
import RequireModuleAccess from '@/components/auth/RequireModuleAccess';
import { loadSession } from '@/features/auth/authSlice';

// Auth
const Login = lazy(() => import('@/pages/auth/Login'));

// Access control — Super Admin only, plus every user's own profile
const UserList = lazy(() => import('@/pages/users/UserList'));
const RolePermissions = lazy(() => import('@/pages/roles/RolePermissions'));
const Profile = lazy(() => import('@/pages/profile/Profile'));
const Unauthorized = lazy(() => import('@/pages/Unauthorized'));

// Dashboard
const Dashboard = lazy(() => import('@/pages/dashboard/Dashboard'));

// Home
const TopBannerList = lazy(() => import('@/pages/home/TopBannerList'));
const TopBannerForm = lazy(() => import('@/pages/home/TopBannerForm'));
const BrandList = lazy(() => import('@/pages/home/BrandList'));
const BrandForm = lazy(() => import('@/pages/home/BrandForm'));
const ServiceDepartmentList = lazy(() => import('@/pages/home/ServiceDepartmentList'));
const ServiceDepartmentForm = lazy(() => import('@/pages/home/ServiceDepartmentForm'));
const ServiceItemList = lazy(() => import('@/pages/home/ServiceItemList'));
const ServiceItemForm = lazy(() => import('@/pages/home/ServiceItemForm'));
const VideoList = lazy(() => import('@/pages/home/VideoList'));
const GrowthStatList = lazy(() => import('@/pages/home/GrowthStatList'));
const GrowthStatForm = lazy(() => import('@/pages/home/GrowthStatForm'));
const VideoForm = lazy(() => import('@/pages/home/VideoForm'));
const ClientList = lazy(() => import('@/pages/home/ClientList'));
const ClientForm = lazy(() => import('@/pages/home/ClientForm'));

// Marketing Campaigns
const MarketingCategoryList = lazy(() => import('@/pages/marketingHouse/CategoryList'));
const MarketingCategoryForm = lazy(() => import('@/pages/marketingHouse/CategoryForm'));
const MarketingItemList = lazy(() => import('@/pages/marketingHouse/ItemList'));
const MarketingItemForm = lazy(() => import('@/pages/marketingHouse/ItemForm'));
const MarketingHighlightsList = lazy(() => import('@/pages/marketingHouse/HighlightsList'));
const MarketingImageList = lazy(() => import('@/pages/marketingHouse/ImageList'));
const MarketingImageForm = lazy(() => import('@/pages/marketingHouse/ImageForm'));
const MarketingPosterMediaList = lazy(() => import('@/pages/marketingHouse/PosterMediaList'));
const MarketingIdeaStrategyPlanningList = lazy(() => import('@/pages/marketingHouse/IdeaStrategyPlanningList'));
const MarketingPerformanceModuleList = lazy(() => import('@/pages/marketingHouse/PerformanceModuleList'));
const MarketingOtherActivityCategoryModuleList = lazy(() => import('@/pages/marketingHouse/OtherActivityCategoryModuleList'));
const MarketingOtherActivityItemModuleList = lazy(() => import('@/pages/marketingHouse/OtherActivityItemModuleList'));
const MarketingContentCategoryModuleList = lazy(() => import('@/pages/marketingHouse/ContentCategoryModuleList'));
const MarketingContentItemModuleList = lazy(() => import('@/pages/marketingHouse/ContentItemModuleList'));
const MarketingCommunityProgramModuleList = lazy(() => import('@/pages/marketingHouse/CommunityProgramModuleList'));
const MarketingCommunityProgramItemModuleList = lazy(() => import('@/pages/marketingHouse/CommunityProgramItemModuleList'));
const MarketingContentCarouselModuleList = lazy(() => import('@/pages/marketingHouse/ContentCarouselModuleList'));
const MarketingFaqList = lazy(() => import('@/pages/marketingHouse/MarketingFaqList'));
const MarketingStaticsList = lazy(() => import('@/pages/marketingHouse/StaticsList'));
const MarketingStaticsForm = lazy(() => import('@/pages/marketingHouse/StaticsForm'));
const MarketingPerformanceList = lazy(() => import('@/pages/marketingHouse/PerformanceList'));
const MarketingPerformanceForm = lazy(() => import('@/pages/marketingHouse/PerformanceForm'));
const MarketingIdeaStrategyList = lazy(() => import('@/pages/marketingHouse/IdeaStrategyList'));
const MarketingIdeaStrategyForm = lazy(() => import('@/pages/marketingHouse/IdeaStrategyForm'));
const MarketingOtherActivityCategoryList = lazy(() => import('@/pages/marketingHouse/OtherActivityCategoryList'));
const MarketingOtherActivityCategoryForm = lazy(() => import('@/pages/marketingHouse/OtherActivityCategoryForm'));
const MarketingOtherActivityItemList = lazy(() => import('@/pages/marketingHouse/OtherActivityItemList'));
const MarketingOtherActivityItemForm = lazy(() => import('@/pages/marketingHouse/OtherActivityItemForm'));
const MarketingContentCategoryList = lazy(() => import('@/pages/marketingHouse/ContentCategoryList'));
const MarketingContentCategoryForm = lazy(() => import('@/pages/marketingHouse/ContentCategoryForm'));
const MarketingContentItemList = lazy(() => import('@/pages/marketingHouse/ContentItemList'));
const MarketingContentItemForm = lazy(() => import('@/pages/marketingHouse/ContentItemForm'));
const MarketingContentCarouselList = lazy(() => import('@/pages/marketingHouse/ContentCarouselList'));
const MarketingContentCarouselForm = lazy(() => import('@/pages/marketingHouse/ContentCarouselForm'));
const MarketingCommunityProgramList = lazy(() => import('@/pages/marketingHouse/CommunityProgramList'));
const MarketingCommunityProgramForm = lazy(() => import('@/pages/marketingHouse/CommunityProgramForm'));
const MarketingCommunityProgramItemList = lazy(() => import('@/pages/marketingHouse/CommunityProgramItemList'));
const MarketingCommunityProgramItemForm = lazy(() => import('@/pages/marketingHouse/CommunityProgramItemForm'));
const MarketingProjectList = lazy(() => import('@/pages/marketingHouse/ProjectList'));
const MarketingProjectForm = lazy(() => import('@/pages/marketingHouse/ProjectForm'));
const MarketingFormList = lazy(() => import('@/pages/marketingHouse/FormList'));
const MarketingWizard = lazy(() => import('@/pages/marketingHouse/Wizard'));
const MarketingBulkUpload = lazy(() => import('@/pages/marketingHouse/BulkUpload'));

// Creative House
const CreativeCategoryList = lazy(() => import('@/pages/creativeHouse/CategoryList'));
const CreativeCategoryForm = lazy(() => import('@/pages/creativeHouse/CategoryForm'));
const CreativeItemList = lazy(() => import('@/pages/creativeHouse/ItemList'));
const CreativeItemForm = lazy(() => import('@/pages/creativeHouse/ItemForm'));
const CreativeApproachList = lazy(() => import('@/pages/creativeHouse/ApproachList'));
const CreativeApproachForm = lazy(() => import('@/pages/creativeHouse/ApproachForm'));
const CreativeFinalOutputList = lazy(() => import('@/pages/creativeHouse/FinalOutputList'));
const CreativeFinalOutputForm = lazy(() => import('@/pages/creativeHouse/FinalOutputForm'));
const CreativeProjectList = lazy(() => import('@/pages/creativeHouse/ProjectList'));
const CreativeProjectForm = lazy(() => import('@/pages/creativeHouse/ProjectForm'));
const CreativeWizard = lazy(() => import('@/pages/creativeHouse/Wizard'));

// Development House
const DevCategoryList = lazy(() => import('@/pages/developmentHouse/CategoryList'));
const DevCategoryForm = lazy(() => import('@/pages/developmentHouse/CategoryForm'));
const DevItemList = lazy(() => import('@/pages/developmentHouse/ItemList'));
const DevItemForm = lazy(() => import('@/pages/developmentHouse/ItemForm'));

// Group Service
const GroupTopBannerList = lazy(() => import('@/pages/groupService/TopBannerList'));
const GroupTopBannerForm = lazy(() => import('@/pages/groupService/TopBannerForm'));
const GroupServiceCategoryList = lazy(() => import('@/pages/groupService/ServiceCategoryList'));
const GroupServiceCategoryForm = lazy(() => import('@/pages/groupService/ServiceCategoryForm'));
const GroupServiceItemList = lazy(() => import('@/pages/groupService/ServiceItemList'));
const GroupServiceItemForm = lazy(() => import('@/pages/groupService/ServiceItemForm'));
const GroupServiceWizard = lazy(() => import('@/pages/groupService/Wizard'));
const GroupSingleServiceImageList = lazy(() => import('@/pages/groupService/SingleServiceImageList'));
const GroupSingleServiceImageForm = lazy(() => import('@/pages/groupService/SingleServiceImageForm'));
const GroupRecentWorkList = lazy(() => import('@/pages/groupService/RecentWorkList'));
const GroupRecentWorkForm = lazy(() => import('@/pages/groupService/RecentWorkForm'));
const GroupPortfolioCategoryList = lazy(() => import('@/pages/groupService/PortfolioCategoryList'));
const GroupPortfolioCategoryForm = lazy(() => import('@/pages/groupService/PortfolioCategoryForm'));
const GroupPortfolioItemList = lazy(() => import('@/pages/groupService/PortfolioItemList'));
const GroupPortfolioItemForm = lazy(() => import('@/pages/groupService/PortfolioItemForm'));
const CreatorPlatformList = lazy(() => import('@/pages/groupService/CreatorPlatformList'));
const CreatorPlatformForm = lazy(() => import('@/pages/groupService/CreatorPlatformForm'));
const SuccessStoriesList = lazy(() => import('@/pages/groupService/SuccessStoriesList'));
const SuccessStoriesForm = lazy(() => import('@/pages/groupService/SuccessStoriesForm'));
const GroupServiceItemFaqList = lazy(() => import('@/pages/groupService/FaqList'));
const GroupServiceItemFaqForm = lazy(() => import('@/pages/groupService/FaqForm'));

// Blog
const BlogCategoryList = lazy(() => import('@/pages/blog/CategoryList'));
const BlogCategoryForm = lazy(() => import('@/pages/blog/CategoryForm'));
const BlogSubCategoryList = lazy(() => import('@/pages/blog/SubCategoryList'));
const BlogSubCategoryForm = lazy(() => import('@/pages/blog/SubCategoryForm'));
const BlogItemList = lazy(() => import('@/pages/blog/ItemList'));
const BlogItemForm = lazy(() => import('@/pages/blog/ItemForm'));

// Jobs
const JobCategoryList = lazy(() => import('@/pages/jobs/CategoryList'));
const JobCategoryForm = lazy(() => import('@/pages/jobs/CategoryForm'));
const JobListPage = lazy(() => import('@/pages/jobs/JobListPage'));
const JobListForm = lazy(() => import('@/pages/jobs/JobListForm'));
const JobApplicantList = lazy(() => import('@/pages/jobs/ApplicantList'));
const JobApplicantDetail = lazy(() => import('@/pages/jobs/ApplicantDetail'));

// Gallery
const GalleryImageList = lazy(() => import('@/pages/gallery/ImageList'));
const GalleryImageForm = lazy(() => import('@/pages/gallery/ImageForm'));
const GalleryVideoList = lazy(() => import('@/pages/gallery/VideoList'));
const GalleryVideoForm = lazy(() => import('@/pages/gallery/VideoForm'));

// Templates
const AuthorTemplateList = lazy(() => import('@/pages/templates/AuthorList'));
const AuthorTemplateForm = lazy(() => import('@/pages/templates/AuthorForm'));
const BannerTitleList = lazy(() => import('@/pages/templates/BannerTitleList'));
const BannerTitleForm = lazy(() => import('@/pages/templates/BannerTitleForm'));
const BookCallList = lazy(() => import('@/pages/templates/BookCallList'));
const BookCallForm = lazy(() => import('@/pages/templates/BookCallForm'));
const UserChoiceList = lazy(() => import('@/pages/templates/UserChoiceList'));
const UserChoiceForm = lazy(() => import('@/pages/templates/UserChoiceForm'));
const OurAdvantageList = lazy(() => import('@/pages/templates/OurAdvantageList'));
const OurAdvantageForm = lazy(() => import('@/pages/templates/OurAdvantageForm'));
const SuccessStoriesProjectList = lazy(() => import('@/pages/templates/SuccessStoriesProjectList'));
const SuccessStoriesProjectForm = lazy(() => import('@/pages/templates/SuccessStoriesProjectForm'));
const WhatsappTemplateList = lazy(() => import('@/pages/templates/WhatsappTemplateList'));
const WhatsappTemplateForm = lazy(() => import('@/pages/templates/WhatsappTemplateForm'));
const AdminPostList = lazy(() => import('@/pages/templates/AdminPostList'));
const AdminPostForm = lazy(() => import('@/pages/templates/AdminPostForm'));
const PageList = lazy(() => import('@/pages/templates/PageList'));
const PageForm = lazy(() => import('@/pages/templates/PageForm'));

// Contact
const ContactUsList = lazy(() => import('@/pages/contact/ContactUsList'));
const MeetingList = lazy(() => import('@/pages/meetings/MeetingList'));
const MeetingAvailability = lazy(() => import('@/pages/meetings/MeetingAvailability'));
const HostUnavailability = lazy(() => import('@/pages/meetings/HostUnavailability'));
const BookingHosts = lazy(() => import('@/pages/meetings/BookingHosts'));

// Growth Services — the three growth landing pages and all of their sections
const GrowthServiceList = lazy(() => import('@/pages/growthServices/ServiceList'));
const GrowthServiceForm = lazy(() => import('@/pages/growthServices/ServiceForm'));
const GrowthSectionList = lazy(() => import('@/pages/growthServices/SectionList'));
const GrowthFeatureList = lazy(() => import('@/pages/growthServices/FeatureList'));
const GrowthStatListPage = lazy(() => import('@/pages/growthServices/StatList'));
const GrowthShowcaseList = lazy(() => import('@/pages/growthServices/ShowcaseList'));
const GrowthCaseMetricList = lazy(() => import('@/pages/growthServices/CaseMetricList'));
const GrowthFaqList = lazy(() => import('@/pages/growthServices/FaqList'));
const GrowthCtaList = lazy(() => import('@/pages/growthServices/CtaList'));
const GrowthContentList = lazy(() => import('@/pages/growthServices/ContentList'));

// Podcast — the podcast money page and all of its sections
const PodcastPageList = lazy(() => import('@/pages/podcast/PageList'));
const PodcastPageWizard = lazy(() => import('@/pages/podcast/PageWizard'));
const PodcastStatList = lazy(() => import('@/pages/podcast/StatList'));
const PodcastCardList = lazy(() => import('@/pages/podcast/CardList'));
const PodcastStageList = lazy(() => import('@/pages/podcast/StageList'));
const PodcastShotList = lazy(() => import('@/pages/podcast/ShotList'));
const PodcastFaqList = lazy(() => import('@/pages/podcast/FaqList'));
const PodcastCtaList = lazy(() => import('@/pages/podcast/CtaList'));

// Home Page Sections
const HomePageSectionList = lazy(() => import('@/pages/settings/HomePageSectionList'));
const HomePageSectionForm = lazy(() => import('@/pages/settings/HomePageSectionForm'));
const HomePageSectionItemList = lazy(() => import('@/pages/settings/HomePageSectionItemList'));
const HomePageSectionItemForm = lazy(() => import('@/pages/settings/HomePageSectionItemForm'));

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { token } = useAppSelector((state) => state.auth);
  const location = useLocation();
  // Remember where the user was headed (e.g. a meeting deep link from an owner
  // email) so Login can return them there instead of the dashboard.
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { token } = useAppSelector((state) => state.auth);
  if (token) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

export default function App() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  // Listens for 401 session-expiry events from the Axios interceptor
  // and navigates to /login WITHOUT a full browser page refresh
  useEffect(() => {
    const handleAuthLogout = () => {
      dispatch(logout());
      // Preserve where the user was — including query strings like a meeting
      // deep link from an owner email — so Login can return them there.
      // window.location includes the router basename, so strip it.
      const { pathname, search } = window.location;
      const from = (pathname.startsWith('/admin') ? pathname.slice('/admin'.length) || '/' : pathname) + search;
      navigate('/login', { replace: true, state: { from } });
    };
    window.addEventListener('auth:logout', handleAuthLogout);
    return () => window.removeEventListener('auth:logout', handleAuthLogout);
  }, [dispatch, navigate]);

  /* Re-read the role and its permissions once per load. The cached copy drew
   * the first paint; this makes sure a change made by a Super Admin since the
   * last sign-in is picked up on a refresh rather than a re-login. */
  const { token } = useAppSelector((state) => state.auth);
  useEffect(() => {
    if (token) dispatch(loadSession());
  }, [token, dispatch]);

  return (
    <Suspense fallback={<AppLoader />}>
      <Routes>
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />

        {/* Every route below is checked twice: `ProtectedRoute` for a session,
            then `RequireModuleAccess` for the signed-in role's permission on the
            module that owns the path. Typing a URL therefore gets the same answer
            as clicking a menu item — and the API enforces it a third time. */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <RequireModuleAccess>
                <Layout />
              </RequireModuleAccess>
            </ProtectedRoute>
          }
        >
          {/* Available to every signed-in admin, whatever their role. */}
          <Route path="profile" element={<Profile />} />
          <Route path="unauthorized" element={<Unauthorized />} />

          {/* Super Admin only — enforced by the guard above and by the API. */}
          <Route path="users" element={<UserList />} />
          <Route path="roles" element={<RolePermissions />} />
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />

          {/* Home */}
          <Route path="home/top-banner" element={<TopBannerList />} />
          <Route path="home/top-banner/add" element={<TopBannerForm />} />
          <Route path="home/top-banner/edit/:id" element={<TopBannerForm />} />
          <Route path="home/brands" element={<BrandList />} />
          <Route path="home/brands/add" element={<BrandForm />} />
          <Route path="home/brands/edit/:id" element={<BrandForm />} />
          <Route path="home/service-department" element={<ServiceDepartmentList />} />
          <Route path="home/service-department/add" element={<ServiceDepartmentForm />} />
          <Route path="home/service-department/edit/:id" element={<ServiceDepartmentForm />} />
          <Route path="home/service-category" element={<ServiceItemList />} />
          <Route path="home/service-category/add" element={<ServiceItemForm />} />
          <Route path="home/service-category/edit/:id" element={<ServiceItemForm />} />
          <Route path="home/video" element={<VideoList />} />
          <Route path="home/growth-stats" element={<GrowthStatList />} />
          <Route path="home/growth-stats/add" element={<GrowthStatForm />} />
          <Route path="home/growth-stats/edit/:id" element={<GrowthStatForm />} />
          <Route path="home/video/add" element={<VideoForm />} />
          <Route path="home/video/edit/:id" element={<VideoForm />} />
          <Route path="home/client" element={<ClientList />} />
          <Route path="home/client/add" element={<ClientForm />} />
          <Route path="home/client/edit/:id" element={<ClientForm />} />

          {/* Marketing Campaigns */}
          <Route path="marketing/category" element={<MarketingCategoryList />} />
          <Route path="marketing/category/add" element={<MarketingCategoryForm />} />
          <Route path="marketing/category/edit/:id" element={<MarketingCategoryForm />} />
          <Route path="marketing/item" element={<MarketingItemList />} />
          <Route path="marketing/highlights" element={<MarketingHighlightsList />} />
          <Route path="marketing/poster-media" element={<MarketingPosterMediaList />} />
          <Route path="marketing/idea-strategy-planning" element={<MarketingIdeaStrategyPlanningList />} />
          <Route path="marketing/performance" element={<MarketingPerformanceModuleList />} />
          <Route path="marketing/add-on-activities-category" element={<MarketingOtherActivityCategoryModuleList />} />
          <Route path="marketing/add-on-activities-item" element={<MarketingOtherActivityItemModuleList />} />
          <Route path="marketing/content-category" element={<MarketingContentCategoryModuleList />} />
          <Route path="marketing/content-item" element={<MarketingContentItemModuleList />} />
          <Route path="marketing/content-carousel" element={<MarketingContentCarouselModuleList />} />
          <Route path="marketing/community-program" element={<MarketingCommunityProgramModuleList />} />
          <Route path="marketing/community-program-item" element={<MarketingCommunityProgramItemModuleList />} />
          <Route path="marketing/faq" element={<MarketingFaqList />} />
          <Route path="marketing/item/add" element={<MarketingItemForm />} />
          <Route path="marketing/item/edit/:id" element={<MarketingItemForm />} />
          <Route path="marketing/item/:itemId/images" element={<MarketingImageList />} />
          <Route path="marketing/item/:itemId/images/add" element={<MarketingImageForm />} />
          <Route path="marketing/item/:itemId/images/edit/:id" element={<MarketingImageForm />} />
          <Route path="marketing/item/:itemId/statics" element={<MarketingStaticsList />} />
          <Route path="marketing/item/:itemId/statics/add" element={<MarketingStaticsForm />} />
          <Route path="marketing/item/:itemId/statics/edit/:id" element={<MarketingStaticsForm />} />
          <Route path="marketing/item/:itemId/performance" element={<MarketingPerformanceList />} />
          <Route path="marketing/item/:itemId/performance/add" element={<MarketingPerformanceForm />} />
          <Route path="marketing/item/:itemId/performance/edit/:id" element={<MarketingPerformanceForm />} />
          <Route path="marketing/item/:itemId/idea-strategy" element={<MarketingIdeaStrategyList />} />
          <Route path="marketing/item/:itemId/idea-strategy/add" element={<MarketingIdeaStrategyForm />} />
          <Route path="marketing/item/:itemId/idea-strategy/edit/:id" element={<MarketingIdeaStrategyForm />} />
          <Route path="marketing/item/:itemId/other-activity-category" element={<MarketingOtherActivityCategoryList />} />
          <Route path="marketing/item/:itemId/other-activity-category/add" element={<MarketingOtherActivityCategoryForm />} />
          <Route path="marketing/item/:itemId/other-activity-category/edit/:id" element={<MarketingOtherActivityCategoryForm />} />
          <Route path="marketing/item/:itemId/other-activity-item" element={<MarketingOtherActivityItemList />} />
          <Route path="marketing/item/:itemId/other-activity-item/add" element={<MarketingOtherActivityItemForm />} />
          <Route path="marketing/item/:itemId/other-activity-item/edit/:id" element={<MarketingOtherActivityItemForm />} />
          <Route path="marketing/item/:itemId/content-category" element={<MarketingContentCategoryList />} />
          <Route path="marketing/item/:itemId/content-category/add" element={<MarketingContentCategoryForm />} />
          <Route path="marketing/item/:itemId/content-category/edit/:id" element={<MarketingContentCategoryForm />} />
          <Route path="marketing/item/:itemId/content-item" element={<MarketingContentItemList />} />
          <Route path="marketing/item/:itemId/content-item/add" element={<MarketingContentItemForm />} />
          <Route path="marketing/item/:itemId/content-item/edit/:id" element={<MarketingContentItemForm />} />
          <Route path="marketing/item/:itemId/content-carousel" element={<MarketingContentCarouselList />} />
          <Route path="marketing/item/:itemId/content-carousel/add" element={<MarketingContentCarouselForm />} />
          <Route path="marketing/item/:itemId/content-carousel/edit/:id" element={<MarketingContentCarouselForm />} />
          <Route path="marketing/item/:itemId/community-program" element={<MarketingCommunityProgramList />} />
          <Route path="marketing/item/:itemId/community-program/add" element={<MarketingCommunityProgramForm />} />
          <Route path="marketing/item/:itemId/community-program/edit/:id" element={<MarketingCommunityProgramForm />} />
          <Route path="marketing/item/:itemId/community-program-item" element={<MarketingCommunityProgramItemList />} />
          <Route path="marketing/item/:itemId/community-program-item/add" element={<MarketingCommunityProgramItemForm />} />
          <Route path="marketing/item/:itemId/community-program-item/edit/:id" element={<MarketingCommunityProgramItemForm />} />
          <Route path="marketing/bulk-upload" element={<MarketingBulkUpload />} />
          <Route path="marketing/project" element={<MarketingProjectList />} />
          <Route path="marketing/project/add" element={<MarketingProjectForm />} />
          <Route path="marketing/project/edit/:id" element={<MarketingProjectForm />} />
          <Route path="marketing/form-submissions" element={<MarketingFormList />} />
          <Route path="marketing/wizard" element={<MarketingWizard />} />

          {/* Creative House */}
          <Route path="creative/category" element={<CreativeCategoryList />} />
          <Route path="creative/category/add" element={<CreativeCategoryForm />} />
          <Route path="creative/category/edit/:id" element={<CreativeCategoryForm />} />
          <Route path="creative/item" element={<CreativeItemList />} />
          <Route path="creative/item/add" element={<CreativeItemForm />} />
          <Route path="creative/item/edit/:id" element={<CreativeItemForm />} />
          <Route path="creative/item/:itemId/approach" element={<CreativeApproachList />} />
          <Route path="creative/item/:itemId/approach/add" element={<CreativeApproachForm />} />
          <Route path="creative/item/:itemId/approach/edit/:id" element={<CreativeApproachForm />} />
          <Route path="creative/item/:itemId/final-output" element={<CreativeFinalOutputList />} />
          <Route path="creative/item/:itemId/final-output/add" element={<CreativeFinalOutputForm />} />
          <Route path="creative/item/:itemId/final-output/edit/:id" element={<CreativeFinalOutputForm />} />
          <Route path="creative/approach" element={<CreativeApproachList />} />
          <Route path="creative/approach/add" element={<CreativeApproachForm />} />
          <Route path="creative/approach/edit/:id" element={<CreativeApproachForm />} />
          <Route path="creative/final-output" element={<CreativeFinalOutputList />} />
          <Route path="creative/final-output/add" element={<CreativeFinalOutputForm />} />
          <Route path="creative/final-output/edit/:id" element={<CreativeFinalOutputForm />} />
          <Route path="creative/project" element={<CreativeProjectList />} />
          <Route path="creative/project/add" element={<CreativeProjectForm />} />
          <Route path="creative/project/edit/:id" element={<CreativeProjectForm />} />
          <Route path="creative/wizard" element={<CreativeWizard />} />

          {/* Development House */}
          <Route path="development/category" element={<DevCategoryList />} />
          <Route path="development/category/add" element={<DevCategoryForm />} />
          <Route path="development/category/edit/:id" element={<DevCategoryForm />} />
          <Route path="development/item" element={<DevItemList />} />
          <Route path="development/item/add" element={<DevItemForm />} />
          <Route path="development/item/edit/:id" element={<DevItemForm />} />

          {/* Group Service */}
          {/* Service Department / Service Category under Group Service — separate
              paths from Home, reusing the same CRUD pages (shared data). */}
          <Route path="group-service/service-department" element={<ServiceDepartmentList />} />
          <Route path="group-service/service-department/add" element={<ServiceDepartmentForm />} />
          <Route path="group-service/service-department/edit/:id" element={<ServiceDepartmentForm />} />
          <Route path="group-service/service-category" element={<ServiceItemList />} />
          <Route path="group-service/service-category/add" element={<ServiceItemForm />} />
          <Route path="group-service/service-category/edit/:id" element={<ServiceItemForm />} />
          <Route path="group-service/top-banner" element={<GroupTopBannerList />} />
          <Route path="group-service/top-banner/add" element={<GroupTopBannerForm />} />
          <Route path="group-service/top-banner/edit/:id" element={<GroupTopBannerForm />} />
          <Route path="group-service/category" element={<GroupServiceCategoryList />} />
          <Route path="group-service/category/add" element={<GroupServiceCategoryForm />} />
          <Route path="group-service/category/edit/:id" element={<GroupServiceCategoryForm />} />
          <Route path="group-service/item" element={<GroupServiceItemList />} />
          <Route path="group-service/wizard" element={<GroupServiceWizard />} />
          <Route path="group-service/item/add" element={<GroupServiceItemForm />} />
          <Route path="group-service/item/edit/:id" element={<GroupServiceItemForm />} />
          {/* Service Item Sections — flat pages, scoped via ?groupServiceItemId */}
          <Route path="group-service/single-service-image" element={<GroupSingleServiceImageList />} />
          <Route path="group-service/recent-work" element={<GroupRecentWorkList />} />
          <Route path="group-service/portfolio-category" element={<GroupPortfolioCategoryList />} />
          <Route path="group-service/item/:itemId/images" element={<GroupSingleServiceImageList />} />
          <Route path="group-service/item/:itemId/images/add" element={<GroupSingleServiceImageForm />} />
          <Route path="group-service/item/:itemId/images/edit/:id" element={<GroupSingleServiceImageForm />} />
          <Route path="group-service/item/:itemId/recent-work" element={<GroupRecentWorkList />} />
          <Route path="group-service/item/:itemId/recent-work/add" element={<GroupRecentWorkForm />} />
          <Route path="group-service/item/:itemId/recent-work/edit/:id" element={<GroupRecentWorkForm />} />
          <Route path="group-service/item/:itemId/portfolio-category" element={<GroupPortfolioCategoryList />} />
          <Route path="group-service/item/:itemId/portfolio-category/add" element={<GroupPortfolioCategoryForm />} />
          <Route path="group-service/item/:itemId/portfolio-category/edit/:id" element={<GroupPortfolioCategoryForm />} />
          <Route path="group-service/portfolio-item" element={<GroupPortfolioItemList />} />
          <Route path="group-service/portfolio-item/add" element={<GroupPortfolioItemForm />} />
          <Route path="group-service/portfolio-item/edit/:id" element={<GroupPortfolioItemForm />} />
          <Route path="group-service/creator-platform" element={<CreatorPlatformList />} />
          <Route path="group-service/creator-platform/add" element={<CreatorPlatformForm />} />
          <Route path="group-service/creator-platform/edit/:id" element={<CreatorPlatformForm />} />
          <Route path="group-service/success-stories" element={<SuccessStoriesList />} />
          <Route path="group-service/success-stories/add" element={<SuccessStoriesForm />} />
          <Route path="group-service/success-stories/edit/:id" element={<SuccessStoriesForm />} />
          <Route path="group-service/faq" element={<GroupServiceItemFaqList />} />
          <Route path="group-service/faq/add" element={<GroupServiceItemFaqForm />} />
          <Route path="group-service/faq/edit/:id" element={<GroupServiceItemFaqForm />} />

          {/* Growth Services — child lists are scoped by ?growthServiceId */}
          <Route path="growth-services/service" element={<GrowthServiceList />} />
          <Route path="growth-services/service/add" element={<GrowthServiceForm />} />
          <Route path="growth-services/service/edit/:id" element={<GrowthServiceForm />} />
          <Route path="growth-services/section" element={<GrowthSectionList />} />
          <Route path="growth-services/feature" element={<GrowthFeatureList />} />
          <Route path="growth-services/stat" element={<GrowthStatListPage />} />
          <Route path="growth-services/showcase" element={<GrowthShowcaseList />} />
          <Route path="growth-services/case-metric" element={<GrowthCaseMetricList />} />
          <Route path="growth-services/faq" element={<GrowthFaqList />} />
          <Route path="growth-services/cta" element={<GrowthCtaList />} />
          <Route path="growth-services/content" element={<GrowthContentList />} />

          {/* Podcast — section lists are scoped by ?podcastPageId and ?sectionKey */}
          <Route path="podcast/page" element={<PodcastPageList />} />
          {/* Both add and edit walk the page one band at a time. */}
          <Route path="podcast/page/add" element={<PodcastPageWizard />} />
          <Route path="podcast/page/edit/:id" element={<PodcastPageWizard />} />
          <Route path="podcast/stat" element={<PodcastStatList />} />
          <Route path="podcast/card" element={<PodcastCardList />} />
          <Route path="podcast/stage" element={<PodcastStageList />} />
          <Route path="podcast/shot" element={<PodcastShotList />} />
          <Route path="podcast/faq" element={<PodcastFaqList />} />
          <Route path="podcast/cta" element={<PodcastCtaList />} />

          {/* Blog */}
          <Route path="blog/category" element={<BlogCategoryList />} />
          <Route path="blog/category/add" element={<BlogCategoryForm />} />
          <Route path="blog/category/edit/:id" element={<BlogCategoryForm />} />
          <Route path="blog/sub-category" element={<BlogSubCategoryList />} />
          <Route path="blog/sub-category/add" element={<BlogSubCategoryForm />} />
          <Route path="blog/sub-category/edit/:id" element={<BlogSubCategoryForm />} />
          <Route path="blog/item" element={<BlogItemList />} />
          <Route path="blog/item/add" element={<BlogItemForm />} />
          <Route path="blog/item/edit/:id" element={<BlogItemForm />} />

          {/* Jobs */}
          <Route path="jobs/category" element={<JobCategoryList />} />
          <Route path="jobs/category/add" element={<JobCategoryForm />} />
          <Route path="jobs/category/edit/:id" element={<JobCategoryForm />} />
          <Route path="jobs/list" element={<JobListPage />} />
          <Route path="jobs/list/add" element={<JobListForm />} />
          <Route path="jobs/list/edit/:id" element={<JobListForm />} />
          <Route path="jobs/applicants" element={<JobApplicantList />} />
          <Route path="jobs/applicants/:id" element={<JobApplicantDetail />} />

          {/* Gallery */}
          <Route path="gallery/images" element={<GalleryImageList />} />
          <Route path="gallery/images/add" element={<GalleryImageForm />} />
          <Route path="gallery/images/edit/:id" element={<GalleryImageForm />} />
          <Route path="gallery/videos" element={<GalleryVideoList />} />
          <Route path="gallery/videos/add" element={<GalleryVideoForm />} />
          <Route path="gallery/videos/edit/:id" element={<GalleryVideoForm />} />

          {/* Templates */}
          <Route path="templates/author" element={<AuthorTemplateList />} />
          <Route path="templates/author/add" element={<AuthorTemplateForm />} />
          <Route path="templates/author/edit/:id" element={<AuthorTemplateForm />} />
          <Route path="templates/banner-title" element={<BannerTitleList />} />
          <Route path="templates/banner-title/add" element={<BannerTitleForm />} />
          <Route path="templates/banner-title/edit/:id" element={<BannerTitleForm />} />
          <Route path="templates/book-call" element={<BookCallList />} />
          <Route path="templates/book-call/add" element={<BookCallForm />} />
          <Route path="templates/book-call/edit/:id" element={<BookCallForm />} />
          <Route path="templates/user-choice" element={<UserChoiceList />} />
          <Route path="templates/user-choice/add" element={<UserChoiceForm />} />
          <Route path="templates/user-choice/edit/:id" element={<UserChoiceForm />} />
          <Route path="templates/our-advantage" element={<OurAdvantageList />} />
          <Route path="templates/our-advantage/add" element={<OurAdvantageForm />} />
          <Route path="templates/our-advantage/edit/:id" element={<OurAdvantageForm />} />
          <Route path="templates/success-stories-project" element={<SuccessStoriesProjectList />} />
          <Route path="templates/success-stories-project/add" element={<SuccessStoriesProjectForm />} />
          <Route path="templates/success-stories-project/edit/:id" element={<SuccessStoriesProjectForm />} />
          <Route path="templates/whatsapp" element={<WhatsappTemplateList />} />
          <Route path="templates/whatsapp/add" element={<WhatsappTemplateForm />} />
          <Route path="templates/whatsapp/edit/:id" element={<WhatsappTemplateForm />} />
          <Route path="templates/admin-post" element={<AdminPostList />} />
          <Route path="templates/admin-post/add" element={<AdminPostForm />} />
          <Route path="templates/admin-post/edit/:id" element={<AdminPostForm />} />
          <Route path="templates/page" element={<PageList />} />
          <Route path="templates/page/add" element={<PageForm />} />
          <Route path="templates/page/edit/:id" element={<PageForm />} />

          {/* Contact */}
          <Route path="contact/contact-us" element={<ContactUsList />} />
          <Route path="contact/meetings" element={<MeetingList />} />
          <Route path="contact/host-unavailability" element={<HostUnavailability />} />
          <Route path="contact/meeting-availability" element={<MeetingAvailability />} />
          <Route path="contact/booking-hosts" element={<BookingHosts />} />

          {/* Settings */}
          <Route path="settings/home-sections" element={<HomePageSectionList />} />
          <Route path="settings/home-sections/add" element={<HomePageSectionForm />} />
          <Route path="settings/home-sections/edit/:id" element={<HomePageSectionForm />} />
          <Route path="settings/home-section-items" element={<HomePageSectionItemList />} />
          <Route path="settings/home-section-items/add" element={<HomePageSectionItemForm />} />
          <Route path="settings/home-section-items/edit/:id" element={<HomePageSectionItemForm />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  );
}
