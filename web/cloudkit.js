const cloudKitConfig = {
  containerIdentifier: "iCloud.com.clairepark96.seretary",
  apiToken: "a9f2249172c2a8fdd357a65f18434e3feaf81ec938f5d1b3cfda55f71d376673",
  environment: "development",
};

async function connectCloudKit(onSessionChange) {
  const { containerIdentifier, apiToken, environment } = cloudKitConfig;
  if (!containerIdentifier || !apiToken) return false;

  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.apple-cloudkit.com/ck/2/cloudkit.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });

  CloudKit.configure({
    containers: [{
      containerIdentifier,
      environment,
      apiTokenAuth: {
        apiToken,
        persist: true,
        signInButton: { id: "apple-sign-in-button", theme: "black" },
        signOutButton: { id: "apple-sign-out-button", theme: "black" },
      },
    }],
  });
  const container = CloudKit.getDefaultContainer();

  async function updateSession() {
    try {
      const user = await container.setUpAuth();
      onSessionChange(user ? container.privateCloudDatabase : null);
      const sessionChange = user ? container.whenUserSignsOut() : container.whenUserSignsIn();
      sessionChange.then(updateSession, () => onSessionChange(null, "Apple 계정 연결을 다시 시도해 주세요."));
    } catch {
      onSessionChange(null, "Apple 계정 연결을 시작할 수 없습니다.");
    }
  }

  await updateSession();
  return true;
}

async function fetchCloudRecord(database, recordName, options) {
  try {
    const response = await database.fetchRecords([recordName], options);
    if (response.hasErrors) throw response.errors[0];
    const record = response.records[0];
    if (!record) throw new Error("CloudKit record missing");
    return record;
  } catch (error) {
    if (error?.ckErrorCode === "NOT_FOUND") return null;
    throw error;
  }
}

async function saveCloudRecords(database, changes, options) {
  const records = changes.map(({ record, existing }) => {
    if (!existing) return record;
    if (!existing.recordChangeTag) throw new Error("CloudKit version missing");
    return { ...record, recordChangeTag: existing.recordChangeTag };
  });
  const response = await database.saveRecords(records, options);
  if (response.hasErrors) throw response.errors[0];
  return records.map(({ recordName }) => {
    const saved = response.records.find((record) => record.recordName === recordName);
    if (!saved?.recordChangeTag) throw new Error("CloudKit save result missing");
    return saved;
  });
}

async function saveCloudRecord(database, record, existing) {
  const [saved] = await saveCloudRecords(database, [{ record, existing }]);
  return saved;
}
