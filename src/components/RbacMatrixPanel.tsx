import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Info, Lock, Pencil, Trash2, X } from 'lucide-react';
import { AuthUser, Permission, RbacRoleDefinition, UserRole } from '../types/portal';
import {
  isLockedAdminPermission,
  RBAC_MODULES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  slugifyRoleId,
} from '../utils/rbac';

interface RbacMatrixPanelProps {
  roles: RbacRoleDefinition[];
  users: AuthUser[];
  canEditRoles: boolean;
  saving: boolean;
  showCreateModal: boolean;
  onCloseCreateModal: () => void;
  onSaveRoles: (nextRoles: RbacRoleDefinition[], successMessage?: string) => Promise<boolean>;
}

function cloneRoles(roles: RbacRoleDefinition[]): RbacRoleDefinition[] {
  return roles.map((r) => ({ ...r, permissions: [...r.permissions] }));
}

function rolesEqual(a: RbacRoleDefinition[], b: RbacRoleDefinition[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ra = a[i];
    const rb = b[i];
    if (
      ra.id !== rb.id ||
      ra.name !== rb.name ||
      ra.description !== rb.description ||
      ra.baseRole !== rb.baseRole ||
      ra.permissions.length !== rb.permissions.length
    ) {
      return false;
    }
    const setB = new Set(rb.permissions);
    for (const p of ra.permissions) {
      if (!setB.has(p)) return false;
    }
  }
  return true;
}

export function RbacMatrixPanel({
  roles,
  users,
  canEditRoles,
  saving,
  showCreateModal,
  onCloseCreateModal,
  onSaveRoles,
}: RbacMatrixPanelProps) {
  const [draftRoles, setDraftRoles] = useState<RbacRoleDefinition[]>(() => cloneRoles(roles));
  const [selectedRoleId, setSelectedRoleId] = useState<string>(() => roles[0]?.id || 'admin');
  const [confirmDeleteRoleId, setConfirmDeleteRoleId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Role Create / Edit modal state
  const [editingRole, setEditingRole] = useState<RbacRoleDefinition | null>(null);
  const [modalName, setModalName] = useState('');
  const [modalDescription, setModalDescription] = useState('');
  const [modalBaseRole, setModalBaseRole] = useState<UserRole>('agent');
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    setDraftRoles(cloneRoles(roles));
    setSelectedRoleId((prev) => (roles.some((r) => r.id === prev) ? prev : roles[0]?.id || 'admin'));
  }, [roles]);

  useEffect(() => {
    if (showCreateModal) {
      setEditingRole(null);
      setModalName('');
      setModalDescription('');
      setModalBaseRole('agent');
      setModalError(null);
    }
  }, [showCreateModal]);

  const userCountByRoleId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const user of users) {
      const key = user.roleId || user.role;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [users]);

  const selectedRole = useMemo(
    () => draftRoles.find((r) => r.id === selectedRoleId) || draftRoles[0] || null,
    [draftRoles, selectedRoleId]
  );

  const isDirty = useMemo(() => !rolesEqual(draftRoles, roles), [draftRoles, roles]);

  const selectedUserCount = selectedRole ? userCountByRoleId.get(selectedRole.id) || 0 : 0;

  const togglePermission = (roleId: string, permission: Permission) => {
    if (!canEditRoles || isLockedAdminPermission(roleId, permission)) return;
    setPanelError(null);
    setDraftRoles((prev) =>
      prev.map((role) => {
        if (role.id !== roleId) return role;
        const exists = role.permissions.includes(permission);
        const nextPermissions = exists
          ? role.permissions.filter((p) => p !== permission)
          : [...role.permissions, permission];
        return { ...role, permissions: nextPermissions };
      })
    );
  };

  const handleSaveMatrix = async () => {
    setPanelError(null);
    const ok = await onSaveRoles(draftRoles, 'RBAC roles and permissions saved.');
    if (!ok) {
      setPanelError('Could not save RBAC changes. Please try again.');
    }
  };

  const handleDiscardChanges = () => {
    setDraftRoles(cloneRoles(roles));
    setPanelError(null);
    setConfirmDeleteRoleId(null);
  };

  const openEditModal = (role: RbacRoleDefinition) => {
    setEditingRole(role);
    setModalName(role.name);
    setModalDescription(role.description);
    setModalBaseRole(role.baseRole);
    setModalError(null);
  };

  const closeRoleModal = () => {
    setEditingRole(null);
    setModalError(null);
    onCloseCreateModal();
  };

  const handleModalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = modalName.trim();
    if (!trimmedName) {
      setModalError('Please enter a role name.');
      return;
    }

    if (editingRole) {
      const updatedRoles = draftRoles.map((r) =>
        r.id === editingRole.id
          ? {
              ...r,
              name: trimmedName.slice(0, 60),
              description: modalDescription.trim().slice(0, 220),
              baseRole: r.isSystem ? r.baseRole : modalBaseRole,
            }
          : r
      );
      const ok = await onSaveRoles(updatedRoles, `Updated role "${trimmedName}".`);
      if (ok) {
        closeRoleModal();
      } else {
        setModalError('Failed to update role details.');
      }
      return;
    }

    const baseId = slugifyRoleId(trimmedName);
    let candidateId = baseId;
    let suffix = 2;
    const existingIds = new Set(draftRoles.map((r) => r.id));
    while (existingIds.has(candidateId)) {
      candidateId = `${baseId.slice(0, 42)}-${suffix}`;
      suffix += 1;
    }

    const newRole: RbacRoleDefinition = {
      id: candidateId,
      name: trimmedName.slice(0, 60),
      description:
        modalDescription.trim().slice(0, 220) ||
        `Custom role modeled on ${ROLE_LABELS[modalBaseRole]} permissions.`,
      isSystem: false,
      baseRole: modalBaseRole,
      permissions: [...ROLE_PERMISSIONS[modalBaseRole]],
    };

    const nextRoles = [...draftRoles, newRole];
    const ok = await onSaveRoles(nextRoles, `Created custom role "${newRole.name}".`);
    if (ok) {
      setSelectedRoleId(newRole.id);
      closeRoleModal();
    } else {
      setModalError('Failed to create custom role.');
    }
  };

  const handleDeleteCustomRole = async (role: RbacRoleDefinition) => {
    const count = userCountByRoleId.get(role.id) || 0;
    if (count > 0) {
      setPanelError(
        `Reassign ${count} user(s) from "${role.name}" before deleting this role.`
      );
      setConfirmDeleteRoleId(null);
      return;
    }
    const nextRoles = draftRoles.filter((r) => r.id !== role.id);
    const ok = await onSaveRoles(nextRoles, `Deleted custom role "${role.name}".`);
    if (ok) {
      setConfirmDeleteRoleId(null);
      setSelectedRoleId(nextRoles[0]?.id || 'admin');
    } else {
      setPanelError(`Unable to delete role "${role.name}".`);
    }
  };

  const modalOpen = showCreateModal || editingRole !== null;

  return (
    <div className="space-y-4">
      {/* Info banner matching reference layout */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-600">
        <p className="flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-slate-900">RBAC Permissions Matrix</strong>
            {' — '}
            Create custom roles and toggle granular permissions per portal module.
          </span>
        </p>
        {!canEditRoles && (
          <span className="text-[11px] font-medium text-slate-500 shrink-0">Read-only view</span>
        )}
      </div>

      {panelError && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800"
        >
          {panelError}
        </div>
      )}

      {/* Two-column role cards + module permission matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-[296px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Role Selector Stack */}
        <div
          role="listbox"
          aria-label="Portal roles"
          className="space-y-3"
        >
          {draftRoles.map((role) => {
            const isSelected = selectedRole?.id === role.id;
            const count = userCountByRoleId.get(role.id) || 0;
            return (
              <button
                key={role.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedRoleId(role.id);
                  setConfirmDeleteRoleId(null);
                  setPanelError(null);
                }}
                className={`w-full text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-[#0B3B8C]/[0.025] border-[#0B3B8C] ring-1 ring-[#0B3B8C]/15'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-900 leading-snug">
                    {role.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap shrink-0 mt-0.5">
                    {count} user(s)
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">
                  {role.description || `Configured permissions based on ${ROLE_LABELS[role.baseRole]}.`}
                </p>
                <p className="text-[11px] font-medium text-slate-500 mt-2.5">
                  {role.isSystem ? 'System Role' : `Custom Role · ${ROLE_LABELS[role.baseRole]} base`}
                </p>
              </button>
            );
          })}
        </div>

        {/* Right Module Permissions Card */}
        {selectedRole && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <header className="px-6 py-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  {selectedRole.name} — Module Permissions
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {selectedRole.description || `Permissions for ${selectedRole.name}.`}
                </p>
              </div>
              {canEditRoles && (
                <div className="flex items-center gap-2 shrink-0">
                  {!selectedRole.isSystem &&
                    (confirmDeleteRoleId === selectedRole.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDeleteCustomRole(selectedRole)}
                          className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-lg disabled:opacity-60"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRoleId(null)}
                          className="px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedUserCount > 0) {
                            setPanelError(
                              `Reassign ${selectedUserCount} user(s) from "${selectedRole.name}" before deleting this role.`
                            );
                            return;
                          }
                          setConfirmDeleteRoleId(selectedRole.id);
                        }}
                        aria-label={`Delete role ${selectedRole.name}`}
                        title={
                          selectedUserCount > 0
                            ? `Assigned to ${selectedUserCount} user(s)`
                            : 'Delete custom role'
                        }
                        className="p-2 text-slate-400 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedRole)}
                    aria-label={`Edit role ${selectedRole.name}`}
                    title="Edit role name and description"
                    className="p-2 text-slate-500 hover:text-[#0B3B8C] hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </div>
              )}
            </header>

            {isDirty && canEditRoles && (
              <div className="px-6 py-3 bg-[#0B3B8C]/[0.04] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-[#0B3B8C]">
                  You have unsaved permission changes.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDiscardChanges}
                    disabled={saving}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveMatrix()}
                    disabled={saving}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save permissions'}
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {RBAC_MODULES.map((mod) => (
                <div
                  key={mod.id}
                  className="px-6 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
                >
                  <div className="min-w-0 xl:max-w-[44%]">
                    <h3 className="text-sm font-semibold text-slate-900">{mod.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{mod.description}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                    {mod.actions.map((action) => {
                      const checked = selectedRole.permissions.includes(action.permission);
                      const locked = isLockedAdminPermission(selectedRole.id, action.permission);
                      const disabled = !canEditRoles || locked;
                      return (
                        <label
                          key={action.permission}
                          title={
                            locked
                              ? 'Required for Admin accounts to prevent lockout'
                              : undefined
                          }
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors select-none whitespace-nowrap ${
                            checked
                              ? 'border-[#0B3B8C]/35 bg-[#0B3B8C]/[0.04] text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600'
                          } ${
                            disabled
                              ? 'cursor-not-allowed opacity-85'
                              : 'cursor-pointer hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => togglePermission(selectedRole.id, action.permission)}
                            className="w-3.5 h-3.5 rounded border-slate-300 accent-[#0B3B8C] cursor-inherit"
                          />
                          <span>{action.label}</span>
                          {locked && (
                            <Lock
                              className="w-3 h-3 text-slate-400"
                              aria-label="Locked admin permission"
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Create / Edit Custom Role Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-modal-title"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="role-modal-title" className="text-sm font-semibold text-slate-900">
                {editingRole ? `Edit role — ${editingRole.name}` : 'Create custom role'}
              </h2>
              <button
                type="button"
                onClick={closeRoleModal}
                aria-label="Close role dialog"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleModalSubmit(e)} className="p-6 space-y-4">
              {modalError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
                >
                  {modalError}
                </div>
              )}

              <div>
                <label htmlFor="role-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Role name
                </label>
                <input
                  id="role-name"
                  type="text"
                  required
                  maxLength={60}
                  value={modalName}
                  onChange={(e) => setModalName(e.target.value)}
                  placeholder="e.g. Warehouse Coordinator"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>

              <div>
                <label htmlFor="role-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  id="role-desc"
                  rows={3}
                  maxLength={220}
                  value={modalDescription}
                  onChange={(e) => setModalDescription(e.target.value)}
                  placeholder="Describe what responsibilities this role covers."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C] resize-none"
                />
              </div>

              {!editingRole?.isSystem && (
                <div>
                  <label htmlFor="role-base" className="block text-xs font-medium text-slate-700 mb-1">
                    {editingRole ? 'Base access tier' : 'Starting permissions template'}
                  </label>
                  <select
                    id="role-base"
                    value={modalBaseRole}
                    onChange={(e) => setModalBaseRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                  >
                    <option value="manager">Manager (Orders, refunds, inventory, sync)</option>
                    <option value="agent">CS Agent (Tickets, RMAs, tracking, fulfillments)</option>
                    <option value="viewer">Viewer (Read-only overview &amp; analytics)</option>
                  </select>
                  {!editingRole && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      You can fine-tune every module checkbox immediately after creating the role.
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeRoleModal}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingRole ? 'Save role' : 'Create role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
