/** @type {import('jest').Config} */
// jest-expo's preset already transforms the RN/Expo ESM deps and registers
// RNTL's matchers on import — keep this minimal so we don't override that.
module.exports = {
  preset: 'jest-expo',
  // Honest call-history assertions: each test starts with clean mock.calls/
  // mock.results, so `toHaveBeenCalledWith` etc. can't accidentally pass
  // because a PREVIOUS test's call is still on the tape. Implementations set
  // via mockImplementation/mockResolvedValue are untouched (that needs
  // resetMocks), so per-test beforeEach setup still applies as usual.
  clearMocks: true,
};
