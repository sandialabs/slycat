/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useEffect, useRef } from "react";
import { Popover } from "bootstrap";
import Icon, { type IconName } from "components/Icons/Icon";
import { LAST_ADMINISTRATOR_MESSAGE, type AclRole, type AclTableRow } from "./projectAcl";
import "./edit-ui.css";

const ROLE_LABEL: Record<AclRole, string> = {
  administrator: "Administrator",
  writer: "Writer",
  reader: "Reader",
};

const ROLE_ICON: Record<AclRole, IconName> = {
  administrator: "shield-check",
  writer: "pencil-simple",
  reader: "eye",
};

const REMOVE_AS: Record<AclRole, string> = {
  administrator: "an administrator",
  writer: "a writer",
  reader: "a reader",
};

const USER_ROLES: AclRole[] = ["reader", "writer", "administrator"];
const METAGROUP_ROLES: AclRole[] = ["reader", "writer"];

export const ACL_USERS_LABEL = "Individual Users";
export const ACL_METAGROUPS_LABEL = "Metagroups";
export const ACL_TABLE_LABEL = "Assigned Users and Metagroups";

export type AclRowKind = "user" | "group";

const LAST_ADMINISTRATOR_TITLE = "Last Administrator";
const LAST_ADMINISTRATOR_CONTENT =
  LAST_ADMINISTRATOR_MESSAGE + " Add another administrator before changing this role.";

type ProjectAclTableProps = {
  users: AclTableRow[];
  groups: AclTableRow[];
  /** Full names by user id. Users without an entry show their id alone. */
  userNames?: Record<string, string>;
  /** When given, each row gets a role dropdown. */
  onRoleChange?: (kind: AclRowKind, name: string, from: AclRole, to: AclRole) => void;
  /** When given, each row gets a remove button. */
  onRemove?: (kind: AclRowKind, name: string, role: AclRole) => void;
  disabled?: boolean;
  /** A row whose change is waiting for confirmation; it is highlighted. */
  pendingRow?: { kind: AclRowKind; name: string };
  /** The role to show in the pending row's dropdown until the change is confirmed. */
  pendingRole?: AclRole;
};

const IconLabel: React.FC<{ type: IconName; title: string; children: React.ReactNode }> = ({
  type,
  title,
  children,
}) => (
  <span className="d-inline-flex align-items-center gap-2 mw-100">
    <Icon type={type} title={title} className="edit-project-acl-icon" />
    <span className="text-truncate">{children}</span>
  </span>
);

/**
 * Wraps a control that is locked because its row is the project's only administrator.
 * While locked, hovering or focusing the wrapper shows a popover that explains why. The
 * wrapper takes the hover and focus because a disabled control gets neither.
 */
const LastAdministratorHint: React.FC<{
  locked: boolean;
  className: string;
  children: React.ReactNode;
}> = ({ locked, className, children }) => {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!locked || !ref.current) {
      return;
    }
    const popover = new Popover(ref.current, {
      title: LAST_ADMINISTRATOR_TITLE,
      content: LAST_ADMINISTRATOR_CONTENT,
      placement: "top",
      trigger: "hover focus",
    });
    return () => popover.dispose();
  }, [locked]);

  return (
    <span ref={ref} className={className} tabIndex={locked ? 0 : undefined}>
      {children}
    </span>
  );
};

const ProjectAclTable: React.FC<ProjectAclTableProps> = ({
  users,
  groups,
  userNames = {},
  onRoleChange,
  onRemove,
  disabled = false,
  pendingRow,
  pendingRole,
}) => {
  const colSpan = onRemove ? 3 : 2;
  // The only administrator can't be removed or given another role, so the project
  // always keeps someone who can manage access.
  const administrators = users.filter((row) => row.role === "administrator");
  const soleAdministrator = administrators.length === 1 ? administrators[0].name : undefined;

  const renderRows = (kind: AclRowKind, rows: AclTableRow[]) => {
    if (rows.length === 0) {
      return (
        <tr>
          <td colSpan={colSpan} className="text-muted">
            None assigned
          </td>
        </tr>
      );
    }
    const roles = kind === "user" ? USER_ROLES : METAGROUP_ROLES;
    return rows.map((row) => {
      const fullName = kind === "user" ? userNames[row.name] : undefined;
      const label = fullName || row.name;
      const isPending = pendingRow?.kind === kind && pendingRow?.name === row.name;
      const locked = kind === "user" && row.name === soleAdministrator;
      return (
        <tr
          key={`${kind}-${row.name}`}
          className={isPending ? "edit-project-acl-pending" : undefined}
        >
          <td>
            <IconLabel
              type={kind === "user" ? "user" : "users-three"}
              title={kind === "user" ? "User" : "Metagroup"}
            >
              {label}
              {fullName && fullName !== row.name ? (
                <span className="text-muted ms-2">{row.name}</span>
              ) : null}
            </IconLabel>
          </td>
          <td>
            {onRoleChange ? (
              <LastAdministratorHint locked={locked} className="d-block">
                <select
                  className={"form-select form-select-sm" + (locked ? " pe-none" : "")}
                  aria-label={`Role for ${label}`}
                  value={isPending && pendingRole ? pendingRole : row.role}
                  disabled={disabled || locked}
                  onChange={(event) =>
                    onRoleChange(kind, row.name, row.role, event.target.value as AclRole)
                  }
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABEL[role]}
                    </option>
                  ))}
                </select>
              </LastAdministratorHint>
            ) : (
              <IconLabel type={ROLE_ICON[row.role]} title={ROLE_LABEL[row.role]}>
                {ROLE_LABEL[row.role]}
              </IconLabel>
            )}
          </td>
          {onRemove ? (
            <td className="text-end">
              <LastAdministratorHint locked={locked} className="d-inline-block">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger"
                  title={locked ? undefined : `Remove ${label} as ${REMOVE_AS[row.role]}`}
                  disabled={disabled || locked}
                  onClick={() => onRemove(kind, row.name, row.role)}
                >
                  <Icon type="trash-can" title={`Remove ${label}`} />
                  <span className="visually-hidden">Remove {label}</span>
                </button>
              </LastAdministratorHint>
            </td>
          ) : null}
        </tr>
      );
    });
  };

  return (
    <div className="table-responsive edit-project-acl-table-wrap">
      <table
        className="table table-sm table-hover align-middle mb-0 edit-project-acl-table"
        aria-label={ACL_TABLE_LABEL}
      >
        <colgroup>
          <col />
          <col className="edit-project-acl-role-col" />
          {onRemove ? <col className="edit-project-acl-remove-col" /> : null}
        </colgroup>
        <tbody>
          <tr className="table-light edit-project-acl-section">
            <th scope="colgroup" colSpan={colSpan}>
              {ACL_USERS_LABEL}
            </th>
          </tr>
          {renderRows("user", users)}
          <tr className="table-light edit-project-acl-section">
            <th scope="colgroup" colSpan={colSpan}>
              {ACL_METAGROUPS_LABEL}
            </th>
          </tr>
          {renderRows("group", groups)}
        </tbody>
      </table>
    </div>
  );
};

export default ProjectAclTable;
