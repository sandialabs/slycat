/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useCallback, useEffect, useRef, useState } from "react";
import client from "js/slycat-web-client";
import * as dialog from "js/slycat-dialog";
import { SLYCAT_AUTH_LABELS } from "utils/ui-labels";
import api_root from "js/slycat-api-root";
import "./edit-ui.css";
import ProjectAclTable, { ACL_METAGROUPS_LABEL, ACL_USERS_LABEL } from "./ProjectAclTable";
import ProjectConfirmDialog, { type ProjectConfirm } from "./ProjectConfirmDialog";
import {
  aclMetagroupRows,
  aclUserRows,
  addMetagroupToAcl,
  addUserToAcl,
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
  const [projectConfirm, setProjectConfirm] = useState<ProjectConfirm | null>(null);
  const cancelProjectConfirm = useCallback(() => setProjectConfirm(null), []);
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

  const addProjectMember = (formElement: HTMLFormElement | null) => {
    if (!formElement) {
      return;
    }
    formElement.classList.add("was-validated");
    if (formElement.checkValidity() !== true) {
      return;
    }
    formElement.classList.remove("was-validated");

    client.get_user({
      uid: newUser,
      success: (user: { uid: string; name: string }) => {
        if (permission === "reader") {
          setProjectConfirm({
            title: "Add Project Reader",
            message:
              "Add " +
              user.name +
              " to the project?  They will have read access to all project data.",
            onOk: () => {
              applyAclChange(
                (current) => addUserToAcl(current, user.uid, "reader"),
                () => setNewUser(""),
              );
            },
          });
        }
        if (permission === "writer") {
          setProjectConfirm({
            title: "Add Project Writer",
            message:
              "Add " +
              user.name +
              " to the project?  They will have read and write access to all project data.",
            onOk: () => {
              applyAclChange(
                (current) => addUserToAcl(current, user.uid, "writer"),
                () => setNewUser(""),
              );
            },
          });
        }
        if (permission === "administrator") {
          setProjectConfirm({
            title: "Add Project Administrator",
            message:
              "Add " +
              user.name +
              " to the project?  They will have read and write access to all project data, and will be able to add and remove other project members.",
            onOk: () => {
              applyAclChange(
                (current) => addUserToAcl(current, user.uid, "administrator"),
                () => setNewUser(""),
              );
            },
          });
        }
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

  const removeProjectMember = (uid: string, role: UserPermission) => {
    if (currentUser.uid === uid) {
      setProjectConfirm({
        title: "Warning!",
        message:
          "You are removing yourself as an administrator. As soon as you confirm, you will be unable to access this project.",
        onOk: () => {
          applyAclChange(
            (current) => removeUserFromAcl(current, uid),
            () => window.location.reload(),
          );
        },
      });
      return;
    }
    if (role === "writer") {
      setProjectConfirm({
        title: "Remove Project Writer",
        message:
          "Remove " +
          uid +
          " from the project?  They will no longer have read and write access to all project data.",
        onOk: () => {
          applyAclChange((current) => removeUserFromAcl(current, uid));
        },
      });
      return;
    }
    if (role === "administrator") {
      setProjectConfirm({
        title: "Remove Project Administrator",
        message:
          "Remove " +
          uid +
          " from the project?  They will no longer have read and write access to all project data, and will no longer be able to add and remove other project members.",
        onOk: () => {
          applyAclChange((current) => removeUserFromAcl(current, uid));
        },
      });
      return;
    }
    setProjectConfirm({
      title: "Remove Project Reader",
      message:
        "Remove " +
        uid +
        " from the project?  They will no longer have read access to all project data.",
      onOk: () => {
        applyAclChange((current) => removeUserFromAcl(current, uid));
      },
    });
  };

  const removeProjectMetagroup = (name: string, role: AclRole) => {
    if (role === "writer") {
      setProjectConfirm({
        title: "Remove Project Writer Metagroup",
        message:
          "Remove metagroup '" +
          name +
          "' from the project?  Members of this group will no longer have read and write access to all project data.",
        onOk: () => {
          applyAclChange((current) => removeMetagroupFromAcl(current, name));
        },
      });
      return;
    }
    setProjectConfirm({
      title: "Remove Project Reader Metagroup",
      message:
        "Remove metagroup '" +
        name +
        "' from the project?  Members of this group will no longer have read access to all project data.",
      onOk: () => {
        applyAclChange((current) => removeMetagroupFromAcl(current, name));
      },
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
    if (metagroupPermission === "reader") {
      setProjectConfirm({
        title: "Add Project Reader Metagroup",
        message:
          "Add metagroup '" +
          groupName +
          "' to the project?  Members of this group will have read access to all project data.",
        onOk: () => {
          applyAclChange(
            (current) => addMetagroupToAcl(current, groupName, "reader"),
            clearMetagroupSelection,
          );
        },
      });
    }
    if (metagroupPermission === "writer") {
      setProjectConfirm({
        title: "Add Project Writer Metagroup",
        message:
          "Add metagroup '" +
          groupName +
          "' to the project?  Members of this group will have read and write access to all project data.",
        onOk: () => {
          applyAclChange(
            (current) => addMetagroupToAcl(current, groupName, "writer"),
            clearMetagroupSelection,
          );
        },
      });
    }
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
          <div className="mb-3">
            <ProjectAclTable
              title={ACL_USERS_LABEL}
              kind="user"
              rows={aclUserRows(acl)}
              removable
              onRemove={removeProjectMember}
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
            <ProjectAclTable
              title={ACL_METAGROUPS_LABEL}
              kind="group"
              rows={aclMetagroupRows(acl)}
              removable
              onRemove={removeProjectMetagroup}
            />
          </div>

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
      <div className="modal-footer">
        <span className="form-text me-auto my-0" role="status">
          {SAVE_STATUS_TEXT[saveStatus]}
        </span>
        <button className="btn btn-primary" type="button" data-bs-dismiss="modal">
          Close
        </button>
      </div>
      {projectConfirm ? (
        <ProjectConfirmDialog confirm={projectConfirm} onCancel={cancelProjectConfirm} />
      ) : null}
    </>
  );
};

export default ManageAccess;
