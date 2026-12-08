/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useCallback, useEffect, useRef, useState } from "react";
import client from "js/slycat-web-client";
import * as dialog from "js/slycat-dialog";
import { SLYCAT_AUTH_LABELS } from "utils/ui-labels";
import api_root from "js/slycat-api-root";
import "./edit-ui.css";
import ProjectAclTable, { type AclRowKind } from "./ProjectAclTable";
import {
  aclMetagroupRows,
  aclUserRows,
  addMetagroupToAcl,
  addUserToAcl,
  administratorCount,
  changeMetagroupRole,
  changeUserRole,
  isRoleUpgrade,
  LAST_ADMINISTRATOR_MESSAGE,
  metagroupPermissionDescription,
  normalizeAcl,
  permissionDescription,
  removeMetagroupFromAcl,
  removeUserFromAcl,
  type AclRole,
  type MetagroupPermission,
  type ProjectAcl,
  type ProjectSnapshot,
  type UserPermission,
} from "./projectAcl";
import useUserNames from "./useUserNames";

const METAGROUP_SEARCH_DEBOUNCE_MS = 800;

type CurrentUser = {
  uid?: string;
  name?: string;
};

type MetagroupSearchResult = {
  name: string;
  owner: string;
  memberCount: number;
};

type ManageAccessProps = {
  project: ProjectSnapshot;
};

type SaveStatus = "idle" | "saving" | "saved" | "error";

const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  idle: "Changes are saved as soon as you confirm them.",
  saving: "Saving...",
  saved: "Changes saved.",
  error: "Your last change was not saved.",
};

const ROLE_LABEL: Record<AclRole, string> = {
  administrator: "Administrator",
  writer: "Writer",
  reader: "Reader",
};

const USER_ACCESS: Record<AclRole, string> = {
  reader: "They will have read access to all project data.",
  writer: "They will have read and write access to all project data.",
  administrator:
    "They will have read and write access to all project data, and will be able to add and remove other project members.",
};

const USER_ACCESS_REMOVED: Record<AclRole, string> = {
  reader: "They will no longer have read access to all project data.",
  writer: "They will no longer have read and write access to all project data.",
  administrator:
    "They will no longer have read and write access to all project data, and will no longer be able to add and remove other project members.",
};

const METAGROUP_ACCESS: Record<AclRole, string> = {
  reader: "Members of this group will have read access to all project data.",
  writer: "Members of this group will have read and write access to all project data.",
  administrator: "",
};

const METAGROUP_ACCESS_REMOVED: Record<AclRole, string> = {
  reader: "Members of this group will no longer have read access to all project data.",
  writer: "Members of this group will no longer have read and write access to all project data.",
  administrator: "",
};

// Shown when a change gives someone access, or more access than they had.
const USER_NEED_TO_KNOW =
  "You must ensure that they have a need-to-know for access to all project data.";
const METAGROUP_NEED_TO_KNOW =
  "You must ensure that every member of this group has a need-to-know for access to all project data.";

/** A change waiting for confirmation in the dialog's footer. */
type PendingChange = {
  question: string;
  detail: string;
  actionLabel: string;
  danger?: boolean;
  /** The table row the change applies to, highlighted while it waits. */
  row?: { kind: AclRowKind; name: string };
  /** For a role change, the role shown in that row's dropdown while it waits. */
  previewRole?: AclRole;
  onConfirm: () => void;
};

const ManageAccess: React.FC<ManageAccessProps> = ({ project }) => {
  const [acl, setAcl] = useState<ProjectAcl>(() => normalizeAcl(project.acl));
  const [permission, setPermission] = useState<UserPermission>("reader");
  const [newUser, setNewUser] = useState("");
  const [currentUser, setCurrentUser] = useState<CurrentUser>({});
  const [metagroupPermission, setMetagroupPermission] = useState<MetagroupPermission>("reader");
  const [metagroupSearch, setMetagroupSearch] = useState("");
  const [metagroupSearchResults, setMetagroupSearchResults] = useState<MetagroupSearchResult[]>([]);
  const [metagroupSearchLoading, setMetagroupSearchLoading] = useState(false);
  const [selectedMetagroup, setSelectedMetagroup] = useState<MetagroupSearchResult | null>(null);
  const membersFormRef = useRef<HTMLFormElement>(null);
  const searchIdRef = useRef(0);
  const [pendingChange, setPendingChange] = useState<PendingChange | null>(null);
  const cancelPendingChange = useCallback(() => setPendingChange(null), []);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const userRows = aclUserRows(acl);
  const userNames = useUserNames(userRows.map((row) => row.name));
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const saving = saveStatus === "saving";
  // Set once a change is saved, so closing the dialog reloads the page and the rest of
  // the page (navbar, Project Details) shows the new access list.
  const accessChangedRef = useRef(false);

  useEffect(() => {
    const modal = document.getElementById("slycat-wizard");
    if (!modal) {
      return;
    }
    const onHidden = () => {
      if (accessChangedRef.current) {
        window.location.reload();
      }
    };
    modal.addEventListener("hidden.bs.modal", onHidden);
    return () => modal.removeEventListener("hidden.bs.modal", onHidden);
  }, []);

  // Saves one confirmed change. Reads the latest project first and applies the change to
  // its ACL, so changes another administrator saved since this dialog opened are kept.
  // Saves run one at a time, so a change confirmed while another is saving builds on it.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSavesRef = useRef(0);

  const saveAclChange = (
    change: (current: ProjectAcl) => ProjectAcl,
    onSaved?: () => void,
  ): Promise<void> =>
    fetch(api_root + "projects/" + encodeURIComponent(project._id), {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            "Couldn't load the latest project access (status " + response.status + ").",
          );
        }
        return response.json();
      })
      .then(
        (latest: ProjectSnapshot) =>
          new Promise<void>((resolve) => {
            const next = change(normalizeAcl(latest.acl));
            // The database rejects a project with no administrators, but the server reports
            // only a generic error, so check the latest ACL here and explain instead. This
            // catches changes another administrator made since this dialog opened.
            if (administratorCount(next) === 0) {
              setAcl(normalizeAcl(latest.acl));
              setSaveStatus("error");
              dialog.dialog({
                title: "Change not saved",
                message:
                  LAST_ADMINISTRATOR_MESSAGE +
                  " Access to this project changed since you opened this dialog, and this change would leave it with none.",
              });
              resolve();
              return;
            }
            client.put_project({
              pid: project._id,
              acl: next,
              success: () => {
                accessChangedRef.current = true;
                setAcl(next);
                if (pendingSavesRef.current === 1) {
                  setSaveStatus("saved");
                }
                onSaved?.();
                resolve();
              },
              error: (request: unknown, status: string, reason_phrase: string) => {
                setAcl(normalizeAcl(latest.acl));
                setSaveStatus("error");
                dialog.ajax_error("Error updating project access.")(request, status, reason_phrase);
                resolve();
              },
            });
          }),
      )
      .catch((error: Error) => {
        setSaveStatus("error");
        dialog.dialog({ title: "Error updating project access", message: error.message });
      });

  const applyAclChange = (change: (current: ProjectAcl) => ProjectAcl, onSaved?: () => void) => {
    setSaveStatus("saving");
    pendingSavesRef.current += 1;
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveAclChange(change, onSaved))
      .then(() => {
        pendingSavesRef.current -= 1;
      });
  };

  useEffect(() => {
    client.get_user({
      success: (user: CurrentUser) => {
        setCurrentUser(user);
      },
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const query = metagroupSearch.trim();
    const searchId = ++searchIdRef.current;

    if (!query) {
      setMetagroupSearchResults([]);
      setMetagroupSearchLoading(false);
      setSelectedMetagroup(null);
      return;
    }

    setMetagroupSearchLoading(true);
    setMetagroupSearchResults([]);
    setSelectedMetagroup(null);

    const timer = window.setTimeout(() => {
      if (cancelled) {
        return;
      }

      fetch(api_root + "groups/" + encodeURIComponent(query))
        .then((response) => {
          if (!response.ok) {
            throw new Error("Group search failed with status " + response.status);
          }
          return response.json();
        })
        .then((groups: Array<{ name: string; owner: string; member_count: number }>) => {
          if (cancelled || searchId !== searchIdRef.current) {
            return;
          }
          const matches = groups.map((group) => ({
            name: group.name,
            owner: group.owner,
            memberCount: group.member_count,
          }));
          setMetagroupSearchResults(matches);
        })
        .catch(() => {
          if (cancelled || searchId !== searchIdRef.current) {
            return;
          }
          setMetagroupSearchResults([]);
        })
        .then(() => {
          if (!cancelled && searchId === searchIdRef.current) {
            setMetagroupSearchLoading(false);
          }
        });
    }, METAGROUP_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [metagroupSearch]);

  const metagroupSearchHelper = (() => {
    const query = metagroupSearch.trim();
    if (!query) {
      return "";
    }
    if (metagroupSearchLoading && metagroupSearchResults.length === 0) {
      return "Searching...";
    }
    if (!metagroupSearchLoading && metagroupSearchResults.length === 0) {
      return "No metagroups match your search.";
    }
    return "";
  })();

  const confirmPendingChange = () => {
    const change = pendingChange;
    setPendingChange(null);
    change?.onConfirm();
  };

  // While a change waits for confirmation: focus its button, and let Escape cancel the
  // change instead of closing the whole dialog.
  useEffect(() => {
    if (!pendingChange) {
      return;
    }
    confirmButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setPendingChange(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [pendingChange]);

  const userLabel = (uid: string) => {
    const name = userNames[uid];
    return name && name !== uid ? name + " (" + uid + ")" : uid;
  };

  const addProjectMember = (formElement: HTMLFormElement | null) => {
    if (!formElement) {
      return;
    }
    formElement.classList.add("was-validated");
    if (formElement.checkValidity() !== true) {
      return;
    }
    formElement.classList.remove("was-validated");

    const role = permission;
    client.get_user({
      uid: newUser,
      success: (user: { uid: string; name: string }) => {
        const label =
          user.name && user.name !== user.uid ? user.name + " (" + user.uid + ")" : user.uid;
        setPendingChange({
          question: "Add " + label + " as " + ROLE_LABEL[role] + "?",
          detail: USER_ACCESS[role] + " " + USER_NEED_TO_KNOW,
          actionLabel: "Add",
          onConfirm: () =>
            applyAclChange(
              (current) => addUserToAcl(current, user.uid, role),
              () => setNewUser(""),
            ),
        });
      },
      error: (request: { status: number }, _status: string, reason_phrase: string) => {
        if (request.status == 404) {
          dialog.dialog({
            title: "Unknown User",
            message:
              "User '" +
              newUser +
              "' couldn't be found.  Ensure that you correctly entered their id, not their name.",
          });
        } else {
          dialog.dialog({
            title: "Error retrieving user information",
            message: reason_phrase,
          });
        }
      },
    });
  };

  const removeAclRow = (kind: AclRowKind, name: string, role: AclRole) => {
    const row = { kind, name };
    if (kind === "group") {
      setPendingChange({
        question: "Remove metagroup '" + name + "'?",
        detail: METAGROUP_ACCESS_REMOVED[role],
        actionLabel: "Remove",
        danger: true,
        row,
        onConfirm: () => applyAclChange((current) => removeMetagroupFromAcl(current, name)),
      });
      return;
    }
    if (currentUser.uid === name) {
      setPendingChange({
        question: "Remove yourself from this project?",
        detail: "As soon as you confirm, you will be unable to access this project.",
        actionLabel: "Remove",
        danger: true,
        row,
        onConfirm: () =>
          applyAclChange(
            (current) => removeUserFromAcl(current, name),
            () => window.location.reload(),
          ),
      });
      return;
    }
    setPendingChange({
      question: "Remove " + userLabel(name) + "?",
      detail: USER_ACCESS_REMOVED[role],
      actionLabel: "Remove",
      danger: true,
      row,
      onConfirm: () => applyAclChange((current) => removeUserFromAcl(current, name)),
    });
  };

  const changeAclRole = (kind: AclRowKind, name: string, from: AclRole, to: AclRole) => {
    if (from === to) {
      setPendingChange(null);
      return;
    }
    const row = { kind, name };
    if (kind === "group") {
      setPendingChange({
        question:
          "Change metagroup '" +
          name +
          "' from " +
          ROLE_LABEL[from] +
          " to " +
          ROLE_LABEL[to] +
          "?",
        detail: isRoleUpgrade(from, to)
          ? METAGROUP_ACCESS[to] + " " + METAGROUP_NEED_TO_KNOW
          : METAGROUP_ACCESS[to],
        actionLabel: "Change role",
        row,
        previewRole: to,
        onConfirm: () =>
          applyAclChange((current) =>
            changeMetagroupRole(current, name, to as MetagroupPermission),
          ),
      });
      return;
    }
    if (currentUser.uid === name && from === "administrator") {
      setPendingChange({
        question: "Change your own role to " + ROLE_LABEL[to] + "?",
        detail:
          "As soon as you confirm, you will no longer be able to manage access to this project.",
        actionLabel: "Change role",
        danger: true,
        row,
        previewRole: to,
        onConfirm: () =>
          applyAclChange(
            (current) => changeUserRole(current, name, to),
            () => window.location.reload(),
          ),
      });
      return;
    }
    setPendingChange({
      question:
        "Change " + userLabel(name) + " from " + ROLE_LABEL[from] + " to " + ROLE_LABEL[to] + "?",
      detail: isRoleUpgrade(from, to) ? USER_ACCESS[to] + " " + USER_NEED_TO_KNOW : USER_ACCESS[to],
      actionLabel: "Change role",
      row,
      previewRole: to,
      onConfirm: () => applyAclChange((current) => changeUserRole(current, name, to)),
    });
  };

  const clearMetagroupSelection = () => {
    setSelectedMetagroup(null);
    setMetagroupSearch("");
  };

  const addProjectMetagroup = (group: MetagroupSearchResult | null = selectedMetagroup) => {
    if (!group) {
      return;
    }
    const groupName = group.name;
    const role = metagroupPermission;
    setPendingChange({
      question: "Add metagroup '" + groupName + "' as " + ROLE_LABEL[role] + "?",
      detail: METAGROUP_ACCESS[role] + " " + METAGROUP_NEED_TO_KNOW,
      actionLabel: "Add",
      onConfirm: () =>
        applyAclChange(
          (current) => addMetagroupToAcl(current, groupName, role),
          clearMetagroupSelection,
        ),
    });
  };

  return (
    <>
      <div className="modal-header">
        <h3 className="modal-title">Manage Access</h3>
        <button
          type="button"
          className="btn-close"
          data-bs-dismiss="modal"
          aria-label="Close"
        ></button>
      </div>
      <div className="modal-body">
        <div className="edit-project-content mt-2 mb-2 mx-3">
          <div className="mb-4">
            <ProjectAclTable
              users={userRows}
              groups={aclMetagroupRows(acl)}
              userNames={userNames}
              onRoleChange={changeAclRole}
              onRemove={removeAclRow}
              disabled={saving}
              pendingRow={pendingChange?.row}
              pendingRole={pendingChange?.previewRole}
            />
          </div>

          <div className="mb-3">
            <form
              id="edit-project-members-form"
              ref={membersFormRef}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                addProjectMember(event.currentTarget);
              }}
            >
              <div className="row g-2 align-items-start">
                <div className="col">
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder={SLYCAT_AUTH_LABELS.username}
                    value={newUser}
                    onChange={(event) => setNewUser(event.target.value)}
                    required
                  />
                  <div className="invalid-feedback">
                    Please enter a {SLYCAT_AUTH_LABELS.username.toLowerCase()}.
                  </div>
                </div>
                <div className="col-4">
                  <select
                    className="form-select form-select-sm"
                    value={permission}
                    onChange={(event) => setPermission(event.target.value as UserPermission)}
                  >
                    <option value="reader">Reader</option>
                    <option value="writer">Writer</option>
                    <option value="administrator">Administrator</option>
                  </select>
                </div>
                <div className="col-auto">
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={!newUser.trim() || saving}
                    onClick={() => addProjectMember(membersFormRef.current)}
                  >
                    Add
                  </button>
                </div>
              </div>
            </form>
            {newUser.trim() ? (
              <p className="form-text text-center mt-1 mb-0">{permissionDescription(permission)}</p>
            ) : null}
          </div>

          <hr className="my-4" />

          <div className="mb-3">
            <div className="mb-2">
              <input
                type="search"
                className="form-control form-control-sm"
                placeholder="Search metagroups..."
                autoComplete="off"
                value={metagroupSearch}
                onChange={(event) => setMetagroupSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    if (selectedMetagroup && !saving) {
                      addProjectMetagroup(selectedMetagroup);
                    }
                    event.preventDefault();
                  }
                }}
              />
            </div>

            {metagroupSearchResults.length > 0 ? (
              <div className="edit-project-metagroups-table-wrap mb-2">
                <table className="edit-project-metagroups-table">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Owner</th>
                      <th scope="col" className="members-col">
                        <span className="members-box">Members</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metagroupSearchResults.map((group) => (
                      <tr
                        key={group.name}
                        className={selectedMetagroup?.name === group.name ? "selected" : undefined}
                        onClick={() => setSelectedMetagroup(group)}
                        onDoubleClick={() => addProjectMetagroup(group)}
                      >
                        <td>{group.name}</td>
                        <td>{group.owner}</td>
                        <td className="members-col">
                          <span className="members-box">{group.memberCount}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {metagroupSearchHelper ? (
              <p className="form-text">
                {metagroupSearchHelper}
                {metagroupSearchLoading ? (
                  <span
                    className="spinner-border spinner-border-sm ms-2"
                    role="status"
                    aria-hidden="true"
                  ></span>
                ) : null}
              </p>
            ) : null}

            <div className="row g-2 align-items-center justify-content-end mt-2">
              <div className="col-4">
                <select
                  className="form-select form-select-sm"
                  value={metagroupPermission}
                  onChange={(event) =>
                    setMetagroupPermission(event.target.value as MetagroupPermission)
                  }
                >
                  <option value="reader">Reader</option>
                  <option value="writer">Writer</option>
                </select>
              </div>
              <div className="col-auto">
                <button
                  className="btn btn-sm btn-primary"
                  type="button"
                  disabled={!selectedMetagroup || saving}
                  onClick={() => addProjectMetagroup()}
                >
                  Add
                </button>
              </div>
            </div>
            {selectedMetagroup ? (
              <p className="form-text text-center mt-1 mb-0">
                {metagroupPermissionDescription(metagroupPermission)}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      {pendingChange ? (
        <div key="confirm-bar" className="modal-footer edit-project-confirm-bar">
          <p className="edit-project-confirm-text mb-0" role="alert">
            <strong>{pendingChange.question}</strong> {pendingChange.detail}
          </p>
          <button className="btn btn-secondary" type="button" onClick={cancelPendingChange}>
            Cancel
          </button>
          <button
            ref={confirmButtonRef}
            className={`btn ${pendingChange.danger ? "btn-danger" : "btn-primary"}`}
            type="button"
            onClick={confirmPendingChange}
          >
            {pendingChange.actionLabel}
          </button>
        </div>
      ) : (
        <div key="status-bar" className="modal-footer">
          <span className="form-text me-auto my-0" role="status">
            {SAVE_STATUS_TEXT[saveStatus]}
          </span>
          <button className="btn btn-primary" type="button" data-bs-dismiss="modal">
            Close
          </button>
        </div>
      )}
    </>
  );
};

export default ManageAccess;
