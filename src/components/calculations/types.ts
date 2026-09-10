export type InputValue =
  | string
  | number
  | boolean
  | null
  | InputValue[]
  | { [key: string]: InputValue }

export type Organisation = {
  id: number
  name: string
  code: string
  description?: string | null
  isActive: boolean
}

export type User = {
  id: number
  email: string
  fullName: string
  role: 'super_admin' | 'standard_user'
  isActive: boolean
  isInternal: boolean
  mustChangePassword: boolean
  currentOrganisationId: number | null
  organisations: Organisation[]
  moduleIds: number[]
}

export type ModuleSummary = {
  id: number
  key: string
  name: string
  category: string
  description: string
  shortDescription: string
  badgeText?: string | null
  availability: string
  isActive: boolean
  isDemo: boolean
  version?: string | null
  hasAccess: boolean
  lockedMessage?: string | null
}

export type ModuleDetail = ModuleSummary & {
  versions: Array<{ id: number; version: string; isCurrent: boolean; notes?: string | null }>
  inputSchema: Array<{
    name: string
    label: string
    type: string
    unit?: string | null
    required: boolean
    options?: string[]
    default?: InputValue
    placeholder?: string
    helpText?: string
    help_text?: string
  }>
  warning?: string | null
  currentVersion?: string | null
}

export type ProjectSummary = {
  id: number
  name: string
  reference?: string | null
  description?: string | null
  organisation: Organisation
  ownerName?: string | null
  createdAt: string
  updatedAt: string
  caseCount: number
  latestCaseAt?: string | null
}

export type CaseRecord = {
  id: number
  title: string
  workflowStatus: string
  notes?: string | null
  assumptions?: string | null
  createdAt: string
  updatedAt: string
  module: { id: number; name: string; key: string; version?: string | null }
  project: { id: number; name: string; organisation: Organisation }
  inputs: Record<string, InputValue>
  inputVersion: number
  latestRun?: {
    id: number
    status: string
    executedAt: string
    inputVersion?: number | null
    logLines: string[]
  } | null
  result?: {
    id: number
    summary: {
      warning: string
      module_version: string
      calculation_timestamp: string
      run_by: string
      metrics: Record<string, string | number | boolean | null>
      recommendations: Record<string, unknown>
      visualisation?: Record<string, unknown>
      module_result?: Record<string, unknown>
      log?: string[]
    }
    chart: {
      title?: string
      series?: Array<{ label: string; value: number }>
      radiation_vs_distance?: Record<string, unknown>
      threshold_bars?: Array<Record<string, unknown>>
      sensitivity?: Array<Record<string, unknown>>
    }
    riskMatrix?: {
      title: string
      rows: string[]
      columns: string[]
      selected: { row: number; column: number }
    } | null
    createdAt: string
  } | null
  uploads: Array<{ id: number; originalName: string; contentType?: string | null; createdAt: string }>
  workflowEvents: Array<{ id: number; fromStatus: string; toStatus: string; note?: string | null; createdAt: string }>
  canEdit: boolean
  clonedFromCaseId?: number | null
}

export type ProjectDetail = ProjectSummary & {
  cases: CaseRecord[]
}

export type ReportExportRecord = {
  id: number
  caseId: number
  resultId: number
  exportType: string
  fileName: string
  createdAt: string
}

export type AuditRecord = {
  id: number
  actionType: string
  objectType: string
  objectId?: string | null
  message?: string | null
  previousValue?: Record<string, unknown> | null
  newValue?: Record<string, unknown> | null
  ipAddress?: string | null
  createdAt: string
  userId?: number | null
  organisationId?: number | null
}

export type DashboardData = {
  appName: string
  organisationName?: string | null
  accessibleModules: ModuleSummary[]
  lockedModules: ModuleSummary[]
  recentProjects: ProjectSummary[]
  recentCases: CaseRecord[]
  recentReports: ReportExportRecord[]
  workflowSummary: Record<string, number>
  quickActions: Array<{ label: string; href: string }>
  adminSummary?: {
    totalOrganisations: number
    totalUsers: number
    activeModules: number
    recentAdminActions: AuditRecord[]
    recentCalculationRuns: number
  }
}
