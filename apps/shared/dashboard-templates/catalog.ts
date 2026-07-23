import type {
  DashboardTemplateForm,
  DashboardTemplateIndustry,
  DashboardTemplateStyle,
} from '../../../packages/schemas/src/index.js';
import { validateDashboardTemplateCatalog } from '../../../packages/schemas/src/dashboard-template.js';
import {
  ECOMMERCE_COMMAND_TEMPLATE,
  OMNICHANNEL_MONITOR_TEMPLATE,
  PLATFORM_OPERATIONS_TEMPLATE,
  PRODUCT_OPERATIONS_TEMPLATE,
} from './ecommerce.js';
import {
  MANAGEMENT_OVERVIEW_TEMPLATE,
  ORGANIZATION_TALENT_TEMPLATE,
} from './companyManagement.js';
import {
  CONTENT_GROWTH_TEMPLATE,
  MEDIA_COMMAND_TEMPLATE,
} from './media.js';

export { validateDashboardTemplateCatalog };

export const DASHBOARD_TEMPLATE_CATALOG = Object.freeze([
  PRODUCT_OPERATIONS_TEMPLATE,
  OMNICHANNEL_MONITOR_TEMPLATE,
  MANAGEMENT_OVERVIEW_TEMPLATE,
  ORGANIZATION_TALENT_TEMPLATE,
  CONTENT_GROWTH_TEMPLATE,
  MEDIA_COMMAND_TEMPLATE,
  ECOMMERCE_COMMAND_TEMPLATE,
  PLATFORM_OPERATIONS_TEMPLATE,
]);

const catalogValidation = validateDashboardTemplateCatalog(DASHBOARD_TEMPLATE_CATALOG);
if (!catalogValidation.valid) {
  throw new Error(`Invalid dashboard template catalog: ${JSON.stringify(catalogValidation.diagnostics)}`);
}

export function getDashboardTemplate(id: string) {
  return DASHBOARD_TEMPLATE_CATALOG.find((template) => template.id === id);
}

export function listDashboardTemplates(filters: {
  industry?: DashboardTemplateIndustry;
  style?: DashboardTemplateStyle;
  form?: DashboardTemplateForm;
  search?: string;
} = {}) {
  const search = String(filters.search || '').trim().toLocaleLowerCase();
  return DASHBOARD_TEMPLATE_CATALOG.filter((template) => {
    if (filters.industry && template.industry !== filters.industry) return false;
    if (filters.style && template.style !== filters.style) return false;
    if (filters.form && template.form !== filters.form) return false;
    if (!search) return true;
    return [template.id, template.name, template.description]
      .some((value) => value.toLocaleLowerCase().includes(search));
  });
}
