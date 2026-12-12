/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */
import * as React from "react";
import { useAppDispatch, useAppSelector } from "../wizard-store/hooks";
import {
  dataLocationType,
  selectDataLocation,
  selectSelectedServerFile,
  selectServerFiles,
  selectServerfileSelected,
  setSelectedServerFile,
  setServerFiles,
  setServerFileSelected,
  setDataLocation,
  setParser,
} from "../wizard-store/reducers/CCAWizardSlice";
import { useGetServerFiles } from "../CCAWizardUtils";
import { SlycatParserControls } from "../slycat-parser-controls/SlycatParserControls";

export const CCAWizardDataSelectionTab = (props: { hidden?: boolean }) => {
  const { hidden = false } = props;
  const dataLocation = useAppSelector(selectDataLocation);
  const serverFiles = useAppSelector(selectServerFiles);
  var selectedServerFile = useAppSelector(selectSelectedServerFile);
  var serverFileSelected = useAppSelector(selectServerfileSelected);
  const getServerFiles = useGetServerFiles();
  const dispatch = useAppDispatch();

  const handleSetParser = React.useCallback(
    (parser: string) => {
      dispatch(setParser(parser));
    },
    [dispatch],
  );

  return (
    <div hidden={hidden}>
      <div className="form-check" style={{ marginLeft: "15px" }}>
        <label>
          <input
            style={{ marginRight: ".5rem" }}
            type="radio"
            name="local-or-remote-radios"
            id="local-radio"
            value="local"
            onChange={React.useCallback(() => {
              dispatch(setDataLocation(dataLocationType.LOCAL));
            }, [dispatch])}
            checked={dataLocation && dataLocation === dataLocationType.LOCAL}
          />
          Local
        </label>
      </div>
      <div className="form-check" style={{ marginLeft: "15px" }}>
        <label>
          <input
            style={{ marginRight: ".5rem" }}
            type="radio"
            name="local-or-remote-radios"
            id="remote-radio"
            value="remote"
            onChange={React.useCallback(() => {
              dispatch(setDataLocation(dataLocationType.REMOTE));
            }, [dispatch])}
            checked={dataLocation && dataLocation === dataLocationType.REMOTE}
          />
          Remote
        </label>
      </div>
      <div className="form-check" style={{ marginLeft: "15px" }}>
        <label>
          <input
            style={{ marginRight: ".5rem" }}
            type="radio"
            name="local-or-remote-radios"
            id="smb-radio"
            value="smb"
            onChange={React.useCallback(() => {
              dispatch(setDataLocation(dataLocationType.SMB));
            }, [dispatch])}
            checked={dataLocation && dataLocation === dataLocationType.SMB}
          />
          Windows Network Share {"(SMB)"}
        </label>
      </div>
      <div className="form-check" style={{ marginLeft: "15px" }}>
        <label>
          <input
            style={{ marginRight: ".5rem" }}
            type="radio"
            name="local-or-remote-radios"
            id="server-radio"
            value="server"
            onChange={React.useCallback(() => {
              dispatch(setDataLocation(dataLocationType.SERVER));
              getServerFiles();
            }, [dispatch, getServerFiles])}
            checked={dataLocation && dataLocation === dataLocationType.SERVER}
          />
          Slycat Server
        </label>
      </div>
      {dataLocation === dataLocationType.SERVER && (
        <div className="form-check ms-5">
          <div className="mb-3 row">
            <label htmlFor="selectmenu1" className="col-sm-2 col-form-label">
              File
            </label>

            <div className="col-sm-10">
              <select
                id="selectmenu1"
                className="form-select"
                name=""
                value={selectedServerFile}
                onChange={(event) => {
                  dispatch(setSelectedServerFile(event.target.value));
                }}
              >
                <option value="">Select project data...</option>

                {serverFiles.map((fileName) => (
                  <option key={fileName} value={fileName}>
                    {fileName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <SlycatParserControls
            setParser={handleSetParser}
          />
        </div>
      )}
    </div>
  );
};
