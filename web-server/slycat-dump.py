# Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
# DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
# retains certain rights in this software.

import argparse
import couchdb
import json
import logging
import os
import shutil
import slycat.hdf5
import time
import sys

parser = argparse.ArgumentParser()
parser.add_argument("output_dir", help="Directory where results will be stored.")
parser.add_argument("--all-projects", action="store_true", help="Dump all projects.")
parser.add_argument(
    "--all-references-bookmarks", action="store_true", help="Dump all projects."
)
parser.add_argument(
    "--couchdb-database",
    default="slycat",
    help="CouchDB database.  Default: %(default)s",
)
parser.add_argument(
    "--couchdb-host", default="localhost", help="CouchDB host.  Default: %(default)s"
)
parser.add_argument(
    "--couchdb-port", type=int, default=5984, help="CouchDB port.  Default: %(default)s"
)
parser.add_argument(
    "--data-store",
    default="data-store",
    help="Path to the hdf5 data storage directory.  Default: %(default)s",
)
parser.add_argument("--force", action="store_true", help="Overwrite existing data.")
parser.add_argument(
    "--project-id",
    default=[],
    action="append",
    help="Project ID to dump.  You may specify --project-id multiple times.",
)
parser.add_argument(
    "--log",
    default="dumpLog.txt",
    help="Path to this scripts log file.  Default: %(default)s",
)
arguments = parser.parse_args()


if os.path.exists(arguments.log):
    os.rename(arguments.log, arguments.log + ".prev")

logging.getLogger().setLevel(logging.INFO)
logging.getLogger().addHandler(logging.FileHandler(arguments.log))
logging.getLogger().handlers[0].setFormatter(
    logging.Formatter("%(levelname)s - %(message)s")
)
# logging.getLogger().handlers[0].setFormatter(logging.Formatter("{} - %(levelname)s - %(message)s".format(sys.argv[0])))

if arguments.force and os.path.exists(arguments.output_dir):
    shutil.rmtree(arguments.output_dir)
if os.path.exists(arguments.output_dir):
    raise Exception("Output directory already exists.")

couchdb = couchdb.Server()[arguments.couchdb_database]

os.makedirs(arguments.output_dir)

if arguments.all_projects:
    arguments.project_id = set(
        arguments.project_id + [row["id"] for row in couchdb.view("slycat/projects")]
    )

if arguments.all_references_bookmarks:
    bookmark_ids = list(row["id"] for row in couchdb.view("slycat/project-bookmarks"))
    reference_ids = list(row["id"] for row in couchdb.view("slycat/references"))
    logging.info("Dumping bookmarks at {0}".format(time.strftime("%X")))
    for bookmark_id in bookmark_ids:
        bookmark = couchdb.get(bookmark_id, attachments=True)
        if len(arguments.project_id) > 0:
            for project_id in arguments.project_id:
                if bookmark["project"] == project_id:
                    json.dump(
                        bookmark,
                        open(
                            os.path.join(
                                arguments.output_dir,
                                "bookmark-%s.json" % bookmark["_id"],
                            ),
                            "w",
                        ),
                    )
        else:
            json.dump(
                bookmark,
                open(
                    os.path.join(
                        arguments.output_dir, "bookmark-%s.json" % bookmark["_id"]
                    ),
                    "w",
                ),
            )
    logging.info("Done with bookmarks at {0}".format(time.strftime("%X")))

    logging.info("Dumping references at {0}".format(time.strftime("%X")))
    for reference_id in reference_ids:
        reference = couchdb.get(reference_id, attachments=True)
        if len(arguments.project_id) > 0:
            for project_id in arguments.project_id:
                if reference["project"] == project_id:
                    json.dump(
                        reference,
                        open(
                            os.path.join(
                                arguments.output_dir,
                                "reference-%s.json" % reference["_id"],
                            ),
                            "w",
                        ),
                    )
        else:
            json.dump(
                reference,
                open(
                    os.path.join(
                        arguments.output_dir, "reference-%s.json" % reference["_id"]
                    ),
                    "w",
                ),
            )
    logging.info("Done with references at {0}".format(time.strftime("%X")))

logging.info("Dumping projects at {0}".format(time.strftime("%X")))
for project_id in arguments.project_id:
    logging.info("Dumping project {0} at {1}".format(project_id, time.strftime("%X")))
    project = couchdb.get(project_id, attachments=True)
    json.dump(
        project,
        open(
            os.path.join(arguments.output_dir, "project-%s.json" % project["_id"]), "w"
        ),
    )
    # dump project data
    project_datas_ids = list(
        row["id"]
        for row in couchdb.view(
            "slycat/project_datas", startkey=project_id, endkey=project_id
        )
    )
    for project_datas_id in project_datas_ids:
        logging.info(
            "Dumping projects-data {0} at {1}".format(
                project_datas_id, time.strftime("%X")
            )
        )
        project_data = couchdb.get(project_datas_id, attachments=True)
        json.dump(
            project_data,
            open(
                os.path.join(
                    arguments.output_dir, "projects-data-%s.json" % project_data["_id"]
                ),
                "w",
            ),
        )
    #TODO: go fined hdf5 files for project datas

    project_arrays = set()

    for row in couchdb.view(
        "slycat/project-models", startkey=project_id, endkey=project_id
    ):
        logging.info("Dumping model %s", row["id"])
        model = couchdb.get(row["id"], attachments=True)
        json.dump(
            model,
            open(
                os.path.join(arguments.output_dir, "model-%s.json" % model["_id"]), "w"
            ),
        )

        artifact_types = model["artifact-types"]
        for key, value in list(model.items()):
            if not key.startswith("artifact:"):
                continue
            artifact_name = key[9:]
            artifact_type = artifact_types[artifact_name]
            if artifact_type == "hdf5":
                if value not in project_arrays:
                    logging.info("Dumping array set %s", value)
                    project_arrays.add(value)
                    try:
                        shutil.copy(
                            slycat.hdf5.path(value, arguments.data_store),
                            os.path.join(
                                arguments.output_dir, "array-set-%s.hdf5" % value
                            ),
                        )
                    except IOError:
                        logging.error(
                            "is the data store directory correct for hdf5 files? we couldn't find the file"
                        )
                        raise Exception("hdf5 file not found")
            elif artifact_type in ["file", "json"]:
                continue  # file artifacts are stored as document attachments, and json artifacts are stored document directly, so we don't have to do anything for them.
            else:
                logging.warning(
                    "Skipping unsupported artifact type: %s %s",
                    artifact_name,
                    artifact_type,
                )
