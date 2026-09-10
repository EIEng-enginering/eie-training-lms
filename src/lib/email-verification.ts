export function isEmailVerificationRequired() {
  return process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
}
