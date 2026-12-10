import api from './api';

const BASE = '/admin/api';

// Generic CRUD service factory
export const createCrudService = (endpoint: string) => ({
  getAll: (params?: Record<string, any>) =>
    api.get(`${BASE}/${endpoint}`, { params }),
  getOne: (id: string) =>
    api.get(`${BASE}/${endpoint}/${id}`),
  create: (data: FormData | Record<string, any>) =>
    api.post(`${BASE}/${endpoint}`, data, {
      headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
    }),
  update: (id: string, data: FormData | Record<string, any>) =>
    api.put(`${BASE}/${endpoint}/${id}`, data, {
      headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
    }),
  delete: (id: string) =>
    api.delete(`${BASE}/${endpoint}/${id}`),
  // Bulk CSV/XLSX export (download) and create-only import. Available on every
  // module built from createCrudController on the API side.
  exportCsv: (params?: Record<string, any>) =>
    api.get(`${BASE}/${endpoint}/export/csv`, { params, responseType: 'blob' }),
  importCsv: (data: FormData) =>
    api.post(`${BASE}/${endpoint}/import/csv`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
});

// Specific services
export const dashboardApi = { getStats: () => api.get(`${BASE}/dashboard`) };

export const topBannerApi = createCrudService('top-banner');
export const brandApi = createCrudService('brands');
export const serviceCategoryApi = createCrudService('service-department');
export const growthStatApi = createCrudService('growth-stats');
export const serviceItemApi = createCrudService('service-category');
export const videoApi = createCrudService('video');
export const clientApi = createCrudService('client');

export const marketingHouseCategoryApi = createCrudService('marketing-house/category');
export const marketingHouseItemApi = {
  ...createCrudService('marketing-house/item'),
  bulkUpload: (data: FormData) =>
    api.post(`${BASE}/marketing-house/item/bulk-upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
};
export const marketingHouseImageApi = createCrudService('marketing-house/image');
export const marketingHouseStaticsApi = createCrudService('marketing-house/statics');
export const marketingHousePerformanceApi = createCrudService('marketing-house/performance');
export const marketingHouseIdeaStrategyApi = createCrudService('marketing-house/idea-strategy');
export const marketingHouseOtherActivityCategoryApi = createCrudService('marketing-house/other-activity-category');
export const marketingHouseOtherActivityItemApi = createCrudService('marketing-house/other-activity-item');
export const marketingHouseContentCategoryApi = createCrudService('marketing-house/content-category');
export const marketingHouseContentItemApi = {
  ...createCrudService('marketing-house/content-item'),
  bulkUpload: (data: FormData) =>
    api.post(`${BASE}/marketing-house/content-item/bulk-upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
};
export const marketingHouseContentCarouselApi = createCrudService('marketing-house/content-carousel');
export const marketingHouseCommunityProgramApi = createCrudService('marketing-house/community-program');
export const marketingHouseCommunityProgramItemApi = {
  ...createCrudService('marketing-house/community-program-item'),
  bulkUpload: (data: FormData) =>
    api.post(`${BASE}/marketing-house/community-program-item/bulk-upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
};
export const marketingHouseProjectApi = createCrudService('marketing-house/project');
export const marketingHouseFaqApi = createCrudService('marketing-house/faq');

// Bulk upload — create many complete Marketing Campaigns records (item + all related
// sections) from a single CSV/XLSX file. `validate` is a dry run; `importBulk`
// writes; `downloadTemplate` returns a sample CSV blob.
export const marketingHouseBulkUploadApi = {
  downloadTemplate: () =>
    api.get(`${BASE}/marketing-house/bulk-upload/template`, { responseType: 'blob' }),
  validate: (data: FormData) =>
    api.post(`${BASE}/marketing-house/bulk-upload/validate`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  importBulk: (data: FormData) =>
    api.post(`${BASE}/marketing-house/bulk-upload/import`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};
export const marketingFormApi = {
  getAll: (params?: Record<string, any>) => api.get(`${BASE}/marketing-house/form`, { params }),
  markRead: (id: string) => api.put(`${BASE}/marketing-house/form/${id}/mark-read`),
  delete: (id: string) => api.delete(`${BASE}/marketing-house/form/${id}`),
};

export const creativeHouseCategoryApi = createCrudService('creative-house/category');
export const creativeHouseItemApi = {
  ...createCrudService('creative-house/item'),
  bulkUpload: (data: FormData) =>
    api.post(`${BASE}/creative-house/item/bulk-upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
};
export const creativeHouseApproachApi = createCrudService('creative-house/approach');
export const creativeHouseFinalOutputApi = createCrudService('creative-house/final-output');
export const creativeHouseProjectApi = createCrudService('creative-house/project');

export const devHouseCategoryApi = createCrudService('development-house/category');
export const devHouseItemApi = createCrudService('development-house/item');

export const groupTopBannerApi = createCrudService('group-service/top-banner');
export const groupServiceCategoryApi = createCrudService('group-service/category');
export const groupServiceItemApi = {
  ...createCrudService('group-service/item'),
  getByCategory: (categoryId: string) => api.get(`${BASE}/group-service/item/service-items/${categoryId}`),
};
export const groupSingleServiceImageApi = createCrudService('group-service/single-service-image');
export const groupRecentWorkApi = createCrudService('group-service/recent-work');
export const groupPortfolioCategoryApi = createCrudService('group-service/portfolio-category');
export const groupPortfolioItemApi = createCrudService('group-service/portfolio-item');
export const creatorPlatformApi = createCrudService('creator-platform');
export const successStoriesApi = createCrudService('success-stories');
export const successStoriesProjectApi = createCrudService('success-stories-project');
export const groupServiceItemFaqApi = createCrudService('group-service-item-faq');

export const monthlyPerformanceCategoryApi = createCrudService('monthly-performance/category');
export const monthlyPerformanceSubcategoryApi = createCrudService('monthly-performance/subcategory');
export const monthlyPerformanceItemApi = createCrudService('monthly-performance/item');
export const socialWorkCategoryApi = createCrudService('social-work/category');
export const socialWorkItemApi = createCrudService('social-work/item');

export const blogCategoryApi = createCrudService('blog/category');
export const blogSubCategoryApi = createCrudService('blog/sub-category');
export const blogItemApi = createCrudService('blog/item');

export const jobCategoryApi = createCrudService('job/category');
export const jobListApi = {
  ...createCrudService('job/list'),
  bulkUpload: (data: FormData) =>
    api.post(`${BASE}/job/list/bulk-upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
};
export const jobApplicantApi = {
  getAll: (params?: Record<string, any>) => api.get(`${BASE}/job/applicant`, { params }),
  getAllApplications: (params?: Record<string, any>) => api.get(`${BASE}/job/applicant/all`, { params }),
  getOne: (id: string) => api.get(`${BASE}/job/applicant/${id}`),
  updateStatus: (id: string, status: string) => api.put(`${BASE}/job/applicant/${id}/status`, { applicationStatus: status }),
  bulkDelete: (ids: string[]) => api.post(`${BASE}/job/applicant/bulk-delete`, { ids }),
  remove: (id: string) => api.delete(`${BASE}/job/applicant/${id}`),
};

export const galleryImageApi = createCrudService('gallery/image');
export const galleryVideoApi = createCrudService('gallery/video');

export const authorTemplateApi = createCrudService('template/author');
export const bannerTitleTemplateApi = createCrudService('template/banner-title');
export const bookCallApi = createCrudService('template/book-call');
export const userChoiceApi = createCrudService('template/user-choice');
export const ourAdvantageApi = createCrudService('template/our-advantage');
export const faqApi = createCrudService('faq');
export const whatsappTemplateApi = createCrudService('whatsapp-template');
export const adminPostApi = createCrudService('admin-post');
export const pageApi = createCrudService('page');

export const contactUsApi = {
  getAll: (params?: Record<string, any>) => api.get(`${BASE}/contact-us`, { params }),
  getOne: (id: string) => api.get(`${BASE}/contact-us/${id}`),
  delete: (id: string) => api.delete(`${BASE}/contact-us/${id}`),
};
export const freeConsultationApi = {
  getCategories: () => api.get(`${BASE}/free-consultation/categories`),
  getSubmissions: (params?: Record<string, any>) => api.get(`${BASE}/free-consultation/submissions`, { params }),
  createCategory: (data: Record<string, any>) => api.post(`${BASE}/free-consultation/categories`, data),
  updateCategory: (id: string, data: Record<string, any>) => api.put(`${BASE}/free-consultation/categories/${id}`, data),
  deleteCategory: (id: string) => api.delete(`${BASE}/free-consultation/categories/${id}`),
  deleteSubmission: (id: string) => api.delete(`${BASE}/free-consultation/submissions/${id}`),
};

export const homePageSectionApi = createCrudService('home-page-section');
export const homePageSectionItemApi = createCrudService('home-page-section-item');

/* Growth Services — the three growth landing pages (YouTube growth, social
   media video editing, podcast editing). One parent record per page plus seven
   child collections, every one of them scoped by `growthServiceId`. */
export const growthServiceApi = createCrudService('growth-service/service');
export const growthServiceSectionApi = createCrudService('growth-service/section');
export const growthServiceFeatureApi = createCrudService('growth-service/feature');
export const growthServiceStatApi = createCrudService('growth-service/stat');
export const growthServiceShowcaseApi = createCrudService('growth-service/showcase');
export const growthServiceCaseMetricApi = createCrudService('growth-service/case-metric');
export const growthServiceFaqApi = createCrudService('growth-service/faq');
export const growthServiceCtaApi = createCrudService('growth-service/cta');
export const growthServiceContentApi = createCrudService('growth-service/content');

/* Podcast — the podcast money page at
   /podcast-video-editing-marketing-services. One parent record plus six section
   collections, every one of them scoped by `podcastPageId` (and, where a
   collection carries more than one band, by `sectionKey`). */
export const podcastPageApi = createCrudService('podcast/page');
export const podcastStatApi = createCrudService('podcast/stat');
export const podcastCardApi = createCrudService('podcast/card');
export const podcastStageApi = createCrudService('podcast/stage');
export const podcastShotApi = createCrudService('podcast/shot');
export const podcastFaqApi = createCrudService('podcast/faq');
export const podcastCtaApi = createCrudService('podcast/cta');

/* Admin access control — Super Admin only, except `profileApi`, which is every
   signed-in user's own account and carries no id (the server works from the
   session, so there is nothing to point at someone else). */
export const adminUserApi = {
  ...createCrudService('users'),
  /** The user types a Super Admin may assign. */
  assignableRoles: () => api.get(`${BASE}/users/roles`),
  /** Issue a fresh generated password; returned once, for handing over. */
  resetPassword: (id: string) => api.post(`${BASE}/users/${id}/reset-password`),
};

export const adminRoleApi = {
  getAll: () => api.get(`${BASE}/roles`),
  getOne: (key: string) => api.get(`${BASE}/roles/${key}`),
  /** The module list the permission matrix is drawn from. */
  catalog: () => api.get(`${BASE}/roles/catalog`),
  update: (key: string, data: Record<string, any>) => api.put(`${BASE}/roles/${key}`, data),
};

export const profileApi = {
  get: () => api.get(`${BASE}/profile`),
  update: (data: Record<string, any>) => api.put(`${BASE}/profile`, data),
  changePassword: (data: { current_password: string; new_password: string }) =>
    api.put(`${BASE}/profile/password`, data),
};

export const meetingApi = {
  getAll: (params?: Record<string, any>) => api.get(`${BASE}/meetings`, { params }),
  getStats: () => api.get(`${BASE}/meetings/stats`),
  getOne: (id: string) => api.get(`${BASE}/meetings/${id}`),
  confirm: (id: string) => api.put(`${BASE}/meetings/${id}/confirm`),
  reject: (id: string) => api.put(`${BASE}/meetings/${id}/reject`),
  reschedule: (id: string, data: { meetingDate: string; meetingTime: string }) =>
    api.put(`${BASE}/meetings/${id}/reschedule`, data),
  getAssignees: () => api.get(`${BASE}/meetings/assignees`),
  assign: (id: string, data: { name: string; email: string }) =>
    api.put(`${BASE}/meetings/${id}/assign`, data),
  checkAvailability: (params: { date: string; excludeId?: string; hostId?: string }) =>
    api.get(`${BASE}/meetings/availability`, { params }),
  updateStatus: (id: string, status: string) => api.put(`${BASE}/meetings/${id}/status`, { status }),
  delete: (id: string) => api.delete(`${BASE}/meetings/${id}`),
};

/* A person visitors can book a 15-minute call with. Exactly one is the
   default (the founder — the only host before multi-host booking); it owns
   every meeting stored without a host and cannot be deleted. */
export interface BookingHost {
  _id: string;
  name: string;
  slug: string;
  title: string;
  email: string;
  photo: string;
  bio: string;
  active: boolean;
  sortOrder: number;
  isDefault: boolean;
  availabilityKey?: string;
  meetingCount?: number;
  upcomingMeetingCount?: number;
  createdAt?: string;
  updatedAt?: string;
}
export type BookingHostInput = Partial<Pick<BookingHost,
  'name' | 'slug' | 'title' | 'email' | 'photo' | 'bio' | 'active' | 'sortOrder'>>;
export const bookingHostApi = {
  getAll: (params?: { active?: 'true' | 'false' }) => api.get(`${BASE}/booking-hosts`, { params }),
  getOne: (id: string) => api.get(`${BASE}/booking-hosts/${id}`),
  create: (data: BookingHostInput) => api.post(`${BASE}/booking-hosts`, data),
  update: (id: string, data: BookingHostInput) => api.put(`${BASE}/booking-hosts/${id}`, data),
  setActive: (id: string, active: boolean) => api.put(`${BASE}/booking-hosts/${id}/status`, { active }),
  delete: (id: string) => api.delete(`${BASE}/booking-hosts/${id}`),
  getRoster: () => api.get(`${BASE}/booking-hosts/roster`),
  saveRoster: (data: BookingRosterInput) => api.put(`${BASE}/booking-hosts/roster`, data),
};

/* Who takes calls, by time slot and day. For a studio (IST) time the first
   matching rule wins: a time-slot rule (that date, then that weekday, then
   every day), then a specific date, a whole month, a weekday; anything with
   no rule goes to the everyday host (Bookable switch), else the default host. */
export interface BookingRosterTimeRule {
  /** Scope: this date; else `weekday` (0 = Sunday); else every day. */
  date?: string;
  weekday?: number;
  /** "HH:mm" in India time, on the quarter hour; `to` is exclusive and may be "24:00". */
  from: string;
  to: string;
  hostId: string;
}
export interface BookingRosterInput {
  weekly?: { weekday: number; hostId: string }[];
  months?: { month: string; hostId: string }[];
  dates?: { date: string; hostId: string }[];
  times?: BookingRosterTimeRule[];
}
export interface BookingRosterPreviewDay {
  date: string;
  weekday: number;
  hostId: string;
  hostName: string;
  source: 'date' | 'month' | 'weekday' | 'everyday' | 'default';
  /** Who actually takes the day: the scheduled host, or the default host
      when the scheduled one has no free time (and he has). */
  takenById: string;
  takenByName: string;
  fallback: boolean;
  /** Whether anyone has a free 15-minute slot left that day. */
  open: boolean;
  /** Time-slot rules that apply that day, most specific first. */
  times?: { from: string; to: string; scope: 'date' | 'weekday' | 'daily'; hostId: string; hostName: string }[];
}
export interface BookingRoster extends Required<BookingRosterInput> {
  updatedAt?: string;
  preview: BookingRosterPreviewDay[];
}

/* The bookable schedule itself — which weekdays are open and which 15-minute
   slots each one offers. One document PER HOST, replaced whole on save, and
   the single source of truth for the public picker as well as the reschedule
   form. Without a hostId the default host's schedule is read/written. */
export interface AvailabilityDay {
  weekday: number; // 0 = Sunday … 6 = Saturday
  enabled: boolean;
  slots: string[]; // enabled slot starts, "HH:mm" in the studio's timezone
}
export interface AvailabilityConfig {
  timezone: string;
  slotStepMinutes: number;
  minNoticeMinutes: number;
  days: AvailabilityDay[];
  /* One-off closures, "YYYY-MM-DD" in the studio's timezone. A listed date is
     unbookable whatever its weekday rules say; removing it restores them. */
  blockedDates: string[];
  /* Date-specific hours: on `date` (studio zone) `slots` replace that
     weekday's slots — extra hours, shorter hours, or [] for closed. */
  dateOverrides: AvailabilityOverride[];
  updatedAt: string | null;
  allSlots: string[];
  weekdayNames: string[];
  host: { id: string; slug: string; name: string; title: string; isDefault: boolean } | null;
}
export interface AvailabilityOverride {
  date: string; // YYYY-MM-DD
  slots: string[];
}
export const meetingAvailabilityApi = {
  get: (hostId?: string) =>
    api.get(`${BASE}/meeting-availability`, { params: hostId ? { hostId } : undefined }),
  update: (data: {
    timezone?: string;
    minNoticeMinutes?: number;
    days: AvailabilityDay[];
    blockedDates?: string[];
    dateOverrides?: AvailabilityOverride[];
  }, hostId?: string) =>
    api.put(`${BASE}/meeting-availability`, data, { params: hostId ? { hostId } : undefined }),
};

/* Admin → Host Unavailability: when each booking host cannot take calls — a
   whole date, a time range or a single slot on a date, or a weekday every
   week. Separate from Booking Availability (meetingAvailabilityApi), which
   is a host's weekly days and slots. Every change is saved on its own. */
export type HostBlockKind = 'date' | 'weekly';
export interface HostBlock {
  id: string;
  kind: HostBlockKind;
  date: string | null;
  weekday: number | null;
  start: string;
  end: string;
  allDay: boolean;
  note: string;
}
export interface HostBlockInput {
  hostId?: string;
  kind: HostBlockKind;
  date?: string;
  weekday?: number;
  allDay?: boolean;
  start?: string;
  end?: string;
  note?: string;
}
/* Each call returns { data: { host, timezone, blocks: HostBlock[] } }; the
   write calls also return existingBookings, the host's meetings inside the
   block, which are kept as they are. */
export const hostUnavailabilityApi = {
  list: (hostId?: string) =>
    api.get(`${BASE}/host-unavailability`, { params: hostId ? { hostId } : undefined }),
  create: (data: HostBlockInput) => api.post(`${BASE}/host-unavailability`, data),
  update: (id: string, data: HostBlockInput) => api.put(`${BASE}/host-unavailability/${id}`, data),
  remove: (id: string) => api.delete(`${BASE}/host-unavailability/${id}`),
};
