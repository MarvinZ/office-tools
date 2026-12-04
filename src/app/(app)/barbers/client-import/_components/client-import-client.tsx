"use client";

import BulkImportClient from "../../_components/bulk-import-client";
import { applyClientImportAction, describeClientFileAction, previewClientImportAction } from "../actions";

const DUPLICATE_ACTIONS = ["skip", "update", "merge", "review"];

export default function ClientImportClient({
  fields,
  locations,
}: {
  fields: { key: string; required?: boolean }[];
  locations: { id: string; name: string }[];
}) {
  return (
    <BulkImportClient
      ns="barbers.clientImport"
      fields={fields}
      templateHref="/barbers/client-import/template"
      duplicateActions={DUPLICATE_ACTIONS}
      locations={locations}
      extra={{}}
      describe={describeClientFileAction}
      preview={previewClientImportAction}
      apply={applyClientImportAction}
    />
  );
}
