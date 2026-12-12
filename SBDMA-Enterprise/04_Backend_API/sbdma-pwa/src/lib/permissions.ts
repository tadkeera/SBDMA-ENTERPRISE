export interface ActorLike {
  permissions?: string[];
}

export interface NavItem {
  key: string;
  label: string;
  path: string;
  anyOf?: string[];
  authenticatedOnly?: boolean;
}

/**
 * Navigation catalogue mirrored from the approved v1.0 screen matrix. Visibility is
 * display-only: every operation is enforced again on the server.
 */
export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'لوحة المتابعة', path: '/', authenticatedOnly: true },
  {
    key: 'inventory',
    label: 'المخزون',
    path: '/inventory',
    anyOf: ['inventory.view', 'inventory.receive', 'inventory.hold'],
  },
  {
    key: 'transport',
    label: 'النقل',
    path: '/transport',
    anyOf: ['transport.approve', 'transport.dispatch', 'transport.receive'],
  },
  {
    key: 'import',
    label: 'الاستيراد والتصدير',
    path: '/import',
    anyOf: ['import.view', 'import.create', 'import.review', 'import.approve'],
  },
  {
    key: 'registration',
    label: 'تسجيل الأدوية',
    path: '/registration',
    anyOf: [
      'registration.view',
      'registration.create',
      'registration.review',
      'registration.approve',
    ],
  },
  {
    key: 'laboratory',
    label: 'المختبر',
    path: '/laboratory',
    anyOf: [
      'laboratory.create',
      'laboratory.review',
      'laboratory.result.approve',
      'laboratory.disposition.apply',
    ],
  },
  {
    key: 'workflow',
    label: 'سير العمل',
    path: '/workflow',
    anyOf: ['workflow.tasks.view', 'workflow.approvals.view', 'workflow.approve'],
  },
  {
    key: 'inspection',
    label: 'التفتيش',
    path: '/inspection',
    anyOf: ['inspection.view', 'inspection.create'],
  },
  {
    key: 'masterdata',
    label: 'البيانات المرجعية',
    path: '/master-data',
    anyOf: ['masterdata.view'],
  },
  {
    key: 'complaints',
    label: 'الشكاوى',
    path: '/complaints',
    anyOf: ['complaints.view', 'complaints.create'],
  },
  {
    key: 'documents',
    label: 'المستندات',
    path: '/documents',
    anyOf: ['documents.view', 'documents.create'],
  },
  {
    key: 'security',
    label: 'إدارة الأمن',
    path: '/security',
    anyOf: ['security.users.manage', 'security.roles.manage', 'security.permissions.view'],
  },
  {
    key: 'integration',
    label: 'تكامل SIAMED',
    path: '/integration',
    anyOf: ['integration.view', 'integration.upload'],
  },
  {
    key: 'notifications',
    label: 'الإشعارات',
    path: '/notifications',
    authenticatedOnly: true,
  },
];

export function hasPermission(
  actor: ActorLike | null | undefined,
  code: string,
): boolean {
  return !!actor?.permissions?.includes(code);
}

export function hasAnyPermission(
  actor: ActorLike | null | undefined,
  codes?: string[],
): boolean {
  if (!codes || codes.length === 0) return true;
  return codes.some((c) => hasPermission(actor, c));
}

export function visibleNavItems(
  actor: ActorLike | null | undefined,
): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => item.authenticatedOnly || hasAnyPermission(actor, item.anyOf),
  );
}
