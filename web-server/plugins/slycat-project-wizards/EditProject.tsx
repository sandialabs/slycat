/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useRef, useState } from "react";
import client from "js/slycat-web-client";
import * as dialog from "js/slycat-dialog";
import "./edit-ui.css";
import type { ProjectSnapshot } from "./projectAcl";

type EditProjectProps = {
  project: ProjectSnapshot;
};

const EditProject: React.FC<EditProjectProps> = ({ project }) => {
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const generalFormRef = useRef<HTMLFormElement>(null);

  const saveProject = (formElement: HTMLFormElement | null) => {
    if (!formElement) {
      return;
    }
    formElement.classList.add("was-validated");
    if (formElement.checkValidity() !== true) {
      return;
    }
    formElement.classList.remove("was-validated");
    client.put_project({
      pid: project._id,
      name,
      description,
      success: () => {
        window.location.reload(true);
      },
      error: dialog.ajax_error("Error updating project."),
    });
  };

  const deleteProjectCache = () => {
    client.delete_project_cache({
      pid: project._id,
      success: () => {},
      error: dialog.ajax_error("Error updating project."),
    });
  };

  return (
    <>
      <div className="modal-header">
        <h3 className="modal-title">Project Name & Info</h3>
        <button
          type="button"
          className="btn-close"
          data-bs-dismiss="modal"
          aria-label="Close"
        ></button>
      </div>
      <div className="modal-body">
        <div className="edit-project-content mt-2 mb-2 mx-3">
          <form
            id="edit-project-form"
            ref={generalFormRef}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              saveProject(event.currentTarget);
            }}
          >
            <div className="mb-3 row required">
              <label htmlFor="slycat-edit-project-name" className="col-sm-2 col-form-label">
                Name
              </label>
              <div className="col-sm-10">
                <input
                  id="slycat-edit-project-name"
                  className="form-control"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
                <div className="invalid-feedback">Please enter a project name.</div>
              </div>
            </div>
            <div className="mb-3 row">
              <label htmlFor="slycat-edit-project-description" className="col-sm-2 col-form-label">
                Description
              </label>
              <div className="col-sm-10">
                <textarea
                  id="slycat-edit-project-description"
                  className="form-control"
                  rows={5}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                ></textarea>
              </div>
            </div>
          </form>
          <div className="mb-3 text-end">
            <button
              className="btn btn-danger"
              type="button"
              data-bs-dismiss="modal"
              onClick={deleteProjectCache}
            >
              Delete Project Media Cache
            </button>
          </div>
        </div>
      </div>
      <div className="modal-footer">
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => saveProject(generalFormRef.current)}
        >
          Save Changes
        </button>
      </div>
    </>
  );
};

export default EditProject;
