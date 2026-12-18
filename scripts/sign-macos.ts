import { sign as signApplication, type SignOptions } from "@electron/osx-sign";

export default async function sign(options: SignOptions): Promise<void> {
  // Fork: fork/install-mac.sh sets this to "none" for local installs; Apple's timestamp server
  // costs about 0.3 s per signed file and only notarization needs it.
  const timestamp = process.env.NEXUS_CODESIGN_TIMESTAMP;
  const { optionsForFile } = options;
  await signApplication({
    ...options,
    batchCodesignCalls: true,
    ...(timestamp
      ? {
          optionsForFile: (filePath, context) => ({
            ...optionsForFile?.(filePath, context),
            timestamp,
          }),
        }
      : {}),
  });
}
