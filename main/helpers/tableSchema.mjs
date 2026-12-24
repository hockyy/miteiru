import registry from "../../native/rust/crates/miteiru-langdata/src/table-schemas.json" with {type: "json"};

// A dataset selects the decoder. Never trust an archive to choose a different
// category. Generic tables outside the registry have their own v1 namespace.
export function tableSchema(dataset) {
  if (typeof dataset !== "string" || !dataset) throw new Error("Missing table dataset");
  if (!Object.hasOwn(registry.datasets, dataset)) return {schemaCategory: dataset, schemaVersion: 1};
  const schemaCategory = registry.datasets[dataset];
  const schemaVersion = registry.versions[schemaCategory];
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) throw new Error("Invalid schema for " + dataset);
  return {schemaCategory, schemaVersion};
}

export function checkTableSchema(dataset, record) {
  const expected = tableSchema(dataset);
  const {schemaCategory = expected.schemaCategory, schemaVersion = 1} = record;
  if (schemaCategory !== expected.schemaCategory || schemaVersion !== expected.schemaVersion) {
    throw new Error(`Unsupported schema for ${dataset}, expected ${expected.schemaCategory} v${expected.schemaVersion}`);
  }
  return expected;
}
