import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AuthUser, RbacRoleDefinition, UserRole } from '../types/portal';
import {
  createPortalUser,
  deletePortalUser,
  fetchRbacConfig,
  fetchUsers,
  saveRbacConfig,
  updatePortalUser,
} from '../utils/authApi';
import { formatDateTime } from '../utils/portalLogic';
import {
  DEFAULT_RBAC_ROLES,
  getRoleDisplayLabel,
  hasPermission,
  setActiveRbacConfig,
} from '../utils/rbac';
import { RbacMatrixPanel } from './RbacMatrixPanel';

interface UsersViewProps {
  currentUser: AuthUser;
  onNotify: (message: string) => void;
  onRbacUpdated?: () => void;
}

const ROLE_TEXT_COLOR: Record<UserRole, string> = {
  admin: 'text-[#0B3B8C]',
  manager: 'text-emerald-700',
  agent: 'text-slate-700',
  viewer: 'text-slate-500',
};

function generateStrongTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function UsersView({ currentUser, onNotify, onRbacUpdated }: UsersViewProps) {
  const canManageUsers = hasPermission(currentUser, 'users:manage');
  const canManageRoles = hasPermission(currentUser, 'roles:manage');

  const [activeTab, setActiveTab] = useState<'users' | 'matrix'>(() =>
    canManageUsers ? 'users' : 'matrix'
  );
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [roles, setRoles] = useState<RbacRoleDefinition[]>(DEFAULT_RBAC_ROLES);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rolesSaving, setRolesSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const [showCreateRoleModal, setShowCreateRoleModal] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [addFullName, setAddFullName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRoleId, setAddRoleId] = useState<string>('agent');
  const [addPassword, setAddPassword] = useState('');
  const [showAddPw, setShowAddPw] = useState(false);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRoleId, setEditRoleId] = useState<string>('agent');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [showEditPw, setShowEditPw] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [configRes, usersRes] = await Promise.all([
        fetchRbacConfig().catch(() => null),
        canManageUsers ? fetchUsers() : Promise.resolve([]),
      ]);
      if (configRes) {
        setActiveRbacConfig(configRes);
        setRoles(configRes.roles);
      }
      setUsers(usersRes);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load user directory.');
    } finally {
      setLoading(false);
    }
  }, [canManageUsers]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const effectiveRoleId = u.roleId || u.role;
      if (roleFilter !== 'all' && effectiveRoleId !== roleFilter) return false;
      if (!q) return true;
      const roleLabel = getRoleDisplayLabel(u).toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const activeCount = useMemo(() => users.filter((u) => u.isActive).length, [users]);
  const adminCount = useMemo(
    () => users.filter((u) => u.role === 'admin' && u.isActive).length,
    [users]
  );

  const handleSaveRoles = useCallback(
    async (nextRoles: RbacRoleDefinition[], successMessage?: string): Promise<boolean> => {
      setRolesSaving(true);
      try {
        const res = await saveRbacConfig(nextRoles);
        setActiveRbacConfig(res.config);
        setRoles(res.config.roles);
        if (canManageUsers) {
          const refreshedUsers = await fetchUsers();
          setUsers(refreshedUsers);
        }
        onRbacUpdated?.();
        onNotify(successMessage || res.message);
        return true;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Failed to save RBAC roles.');
        return false;
      } finally {
        setRolesSaving(false);
      }
    },
    [canManageUsers, onNotify, onRbacUpdated]
  );

  const openAdd = () => {
    setAddFullName('');
    setAddEmail('');
    setAddRoleId(roles.some((r) => r.id === 'agent') ? 'agent' : roles[0]?.id || 'viewer');
    setAddPassword('');
    setShowAddPw(false);
    setAddError(null);
    setShowAddModal(true);
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setAddSaving(true);
    try {
      const selectedRole = roleMap.get(addRoleId);
      const res = await createPortalUser({
        fullName: addFullName.trim(),
        email: addEmail.trim(),
        role: selectedRole?.baseRole || 'viewer',
        roleId: selectedRole?.id || addRoleId,
        password: addPassword,
      });
      setUsers((prev) => [...prev, res.user]);
      setShowAddModal(false);
      onNotify(res.message);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setAddSaving(false);
    }
  };

  const openEdit = (user: AuthUser) => {
    setEditingUser(user);
    setEditFullName(user.fullName);
    setEditRoleId(user.roleId || user.role);
    setEditIsActive(user.isActive);
    setEditPassword('');
    setShowEditPw(false);
    setEditError(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    setEditSaving(true);
    try {
      const selectedRole = roleMap.get(editRoleId);
      const payload: {
        fullName?: string;
        role?: UserRole;
        roleId?: string;
        isActive?: boolean;
        password?: string;
      } = {
        fullName: editFullName.trim(),
        role: selectedRole?.baseRole || editingUser.role,
        roleId: selectedRole?.id || editRoleId,
        isActive: editIsActive,
      };
      if (editPassword.length > 0) {
        payload.password = editPassword;
      }
      const res = await updatePortalUser(editingUser.id, payload);
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setEditingUser(null);
      onNotify(res.message);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (userId: string) => {
    try {
      const res = await deletePortalUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setConfirmDeleteId(null);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete user.');
    }
  };

  const selectedAddRole = roleMap.get(addRoleId);
  const selectedEditRole = roleMap.get(editRoleId);

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Top tab bar matching reference layout */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="User and access management views"
          className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-xl w-fit"
        >
          {canManageUsers && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'users'}
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'users'
                  ? 'bg-white text-slate-900 border border-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              Users &amp; Roles ({users.length})
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'matrix'}
            onClick={() => setActiveTab('matrix')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === 'matrix'
                ? 'bg-white text-slate-900 border border-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900 border border-transparent'
            }`}
          >
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            RBAC Matrix
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'users' && canManageUsers && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add user
            </button>
          )}
          {activeTab === 'matrix' && canManageRoles && (
            <button
              type="button"
              onClick={() => setShowCreateRoleModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              New Custom Role
            </button>
          )}
        </div>
      </div>

      {activeTab === 'matrix' ? (
        <RbacMatrixPanel
          roles={roles}
          users={users}
          canEditRoles={canManageRoles}
          saving={rolesSaving}
          showCreateModal={showCreateRoleModal}
          onCloseCreateModal={() => setShowCreateRoleModal(false)}
          onSaveRoles={handleSaveRoles}
        />
      ) : (
        <div className="space-y-5">
          {/* Summary metrics */}
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Portal users &amp; access roles</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Manage team accounts, reset passwords, and assign system or custom RBAC roles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('matrix')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                Configure RBAC Matrix
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-4 border-t border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Total accounts</p>
                <p className="text-xl font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                  {users.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Active users</p>
                <p className="text-xl font-bold font-mono text-emerald-700 mt-0.5 tabular-nums">
                  {activeCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Active admins</p>
                <p className="text-xl font-bold font-mono text-[#0B3B8C] mt-0.5 tabular-nums">
                  {adminCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Defined roles</p>
                <p className="text-xl font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                  {roles.length}
                </p>
              </div>
            </div>
          </section>

          {/* Directory Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, email, or role..."
                  aria-label="Search portal users"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter users by role"
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="all">All roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            {loadError && (
              <div
                role="alert"
                className="px-6 py-4 text-xs text-rose-700 bg-rose-50 border-b border-rose-200"
              >
                {loadError}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Last sign-in</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                        Loading user directory...
                      </td>
                    </tr>
                  ) : filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                        No matching accounts found.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => {
                      const isSelf = user.id === currentUser.id;
                      return (
                        <tr key={user.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-900">
                              {user.fullName}
                              {isSelf && (
                                <span className="ml-2 text-[11px] font-normal text-slate-500">
                                  (You)
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                              {user.email}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span className={`font-semibold ${ROLE_TEXT_COLOR[user.role]}`}>
                              {getRoleDisplayLabel(user)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={
                                user.isActive
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-rose-700 font-medium'
                              }
                            >
                              {user.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-slate-600 whitespace-nowrap">
                            {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never signed in'}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            {confirmDeleteId === user.id ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(user.id)}
                                  className="px-2.5 py-1 text-[11px] font-medium text-white bg-rose-700 rounded hover:bg-rose-800"
                                >
                                  Confirm delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEdit(user)}
                                  aria-label={`Edit ${user.fullName}`}
                                  className="p-1.5 text-slate-500 hover:text-[#0B3B8C] hover:bg-slate-100 rounded-lg"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(user.id)}
                                    aria-label={`Delete ${user.fullName}`}
                                    className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Add User Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-user-title"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="add-user-title" className="text-sm font-semibold text-slate-900">
                Add portal user
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close add user dialog"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddUser(e)} className="p-6 space-y-4">
              {addError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
                >
                  {addError}
                </div>
              )}

              <div>
                <label htmlFor="add-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full name
                </label>
                <input
                  id="add-name"
                  type="text"
                  required
                  value={addFullName}
                  onChange={(e) => setAddFullName(e.target.value)}
                  placeholder="e.g. Bianca Cruz"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>

              <div>
                <label htmlFor="add-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email address
                </label>
                <input
                  id="add-email"
                  type="email"
                  required
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="bianca.cruz@uratex.com.ph"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>

              <div>
                <label htmlFor="add-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  id="add-role"
                  value={addRoleId}
                  onChange={(e) => setAddRoleId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.isSystem ? '' : ' (Custom)'}
                    </option>
                  ))}
                </select>
                {selectedAddRole && (
                  <p className="text-[11px] text-slate-500 mt-1">{selectedAddRole.description}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="add-pw" className="block text-xs font-medium text-slate-700">
                    Temporary password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAddPassword(generateStrongTempPassword());
                      setShowAddPw(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0B3B8C] hover:underline"
                  >
                    <KeyRound className="w-3 h-3" />
                    Generate strong password
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="add-pw"
                    type={showAddPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-3 pr-10 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddPw((prev) => !prev)}
                    aria-label={showAddPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showAddPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg disabled:opacity-60"
                >
                  {addSaving ? 'Creating...' : 'Create user'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-title"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h2 id="edit-user-title" className="text-sm font-semibold text-slate-900">
                  Edit user account
                </h2>
                <p className="text-[11px] font-mono text-slate-500 truncate">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Close edit user dialog"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-6 space-y-4">
              {editError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs"
                >
                  {editError}
                </div>
              )}

              <div>
                <label htmlFor="edit-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full name
                </label>
                <input
                  id="edit-name"
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>

              <div>
                <label htmlFor="edit-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  id="edit-role"
                  value={editRoleId}
                  disabled={editingUser.id === currentUser.id}
                  onChange={(e) => setEditRoleId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-500"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.isSystem ? '' : ' (Custom)'}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  {editingUser.id === currentUser.id
                    ? 'You cannot change your own admin role.'
                    : selectedEditRole?.description || ''}
                </p>
              </div>

              {editingUser.id !== currentUser.id && (
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="rounded border-slate-300 accent-[#0B3B8C]"
                  />
                  Account is active (can sign in)
                </label>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="edit-pw" className="block text-xs font-medium text-slate-700">
                    Reset password <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setEditPassword(generateStrongTempPassword());
                      setShowEditPw(true);
                    }}
                    className="text-[11px] font-medium text-[#0B3B8C] hover:underline"
                  >
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="edit-pw"
                    type={showEditPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={8}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Leave blank to keep current password"
                    className="w-full pl-3 pr-10 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPw((prev) => !prev)}
                    aria-label={showEditPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showEditPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg disabled:opacity-60"
                >
                  {editSaving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
