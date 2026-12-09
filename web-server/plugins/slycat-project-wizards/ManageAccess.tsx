/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useCallback, useEffect, useRef, useState } from "react";
import client from "js/slycat-web-client";
import * as dialog from "js/slycat-dialog";
import api_root from "js/slycat-api-root";
import "./edit-ui.css";
import ProjectAclTable, { type AclRowKind } from "./ProjectAclTable";
import AccessSearch, { type AccessSearchResult } from "./AccessSearch";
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
  METAGROUP_NEED_TO_KNOW,
  normalizeAcl,
  removeMetagroupFromAcl,
  removeUserFromAcl,
  type AclRole,
  type MetagroupPermission,
  type ProjectAcl,
  type ProjectSnapshot,
  type UserPermission,
  USER_NEED_TO_KNOW,
} from "./projectAcl";
import useUserNames from "./useUserNames";

type CurrentUser = {
  uid?: string;
  name?: string;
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
  const [currentUser, setCurrentUser] = useState<CurrentUser>({});
  const [pendingChange, setPendingChange] = useState<PendingChange | null>(null);
  const cancelPendingChange = useCallback(() => setPendingChange(null), []);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const userRows = aclUserRows(acl);
  const metagroupRows = aclMetagroupRows(acl);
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

  // The panel under the search is the confirmation for an add, so the add is saved as soon
  // as the person presses its Add button.
  const addFromSearch = (result: AccessSearchResult, role: AclRole, done: () => void) => {
    setPendingChange(null);
    if (result.kind === "group") {
      applyAclChange(
        (current) => addMetagroupToAcl(current, result.name, role as MetagroupPermission),
        done,
      );
      return;
    }
    applyAclChange((current) => addUserToAcl(current, result.name, role), done);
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

  return (
    <>
      <div className="modal-header">
        <h3 className="modal-title">Project Access</h3>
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
            <AccessSearch
              existingRole={(kind, name) =>
                (kind === "user" ? userRows : metagroupRows).find((row) => row.name === name)?.role
              }
              disabled={saving}
              onAdd={addFromSearch}
            />
          </div>
          <div className="mb-2">
            <ProjectAclTable
              users={userRows}
              groups={metagroupRows}
              userNames={userNames}
              onRoleChange={changeAclRole}
              onRemove={removeAclRow}
              disabled={saving}
              pendingRow={pendingChange?.row}
              pendingRole={pendingChange?.previewRole}
            />
          </div>
        </div>
      </div>
      {pendingChange ? (
        <div
          key="confirm-bar"
          className="modal-footer edit-project-footer edit-project-confirm-bar"
        >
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
        <div key="status-bar" className="modal-footer edit-project-footer">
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
