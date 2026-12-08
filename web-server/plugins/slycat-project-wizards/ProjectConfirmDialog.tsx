/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import "./edit-ui.css";

export type ProjectConfirm = {
  title: string;
  message: string;
  onOk: () => void;
};

const ProjectConfirmDialog: React.FC<{
  confirm: ProjectConfirm;
  onCancel: () => void;
}> = ({ confirm, onCancel }) => {
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    okRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirm, onCancel]);

  return createPortal(
    <div className="bootstrap-styles">
      <div className="modal edit-project-confirm-overlay">
        <div
          className="modal-dialog modal-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-project-confirm-title"
        >
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title" id="edit-project-confirm-title">
                {confirm.title}
              </h3>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                onClick={onCancel}
              ></button>
            </div>
            <div className="modal-body">
              <p className="mb-0">{confirm.message}</p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-light" onClick={onCancel}>
                Cancel
              </button>
              <button
                ref={okRef}
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  confirm.onOk();
                  onCancel();
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ProjectConfirmDialog;
