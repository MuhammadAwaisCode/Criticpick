export function isValidAuthEmail(value) {
  const email = String(value ?? '').trim();
  return email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function authErrorMessage(error, operation = 'signin') {
  if (error?.status === 429 ||
      error?.code === 'over_request_rate_limit' ||
      error?.code === 'over_email_send_rate_limit') {
    return 'Too many attempts. Please try again later.';
  }

  if (error?.name === 'AuthRetryableFetchError' ||
      error?.status === 0 ||
      error instanceof TypeError) {
    return 'Unable to complete the request. Please try again.';
  }

  switch (error?.code) {
    case 'invalid_credentials':
      return 'Invalid email or password.';
    case 'email_not_confirmed':
      return 'Please verify your email before signing in.';
    case 'weak_password':
      return 'Password does not meet the security requirements.';
    case 'email_address_invalid':
      return 'Enter a valid email address.';
    case 'user_banned':
      return 'Account access is restricted. Please contact support.';
    case 'signup_disabled':
      return 'Registration is currently unavailable.';
    case 'provider_disabled':
    case 'oauth_provider_not_supported':
      return 'Google sign-in is currently unavailable.';
    case 'local_vendor_access_unverified':
      return 'Vendor account access could not be verified. Please contact support.';
    case 'local_signup_session_cleanup_failed':
      return 'Could not clear the session. Please sign out before trying again.';
    case 'local_customer_access_unverified':
      return 'Customer account access could not be verified. Please contact support.';
    default:
      if (operation === 'google') {
        return 'Google authentication could not be completed. Please try again.';
      }
      if (operation === 'signup') {
        return 'Registration could not be completed. Please try again or contact support.';
      }
      return 'Sign-in could not be completed. Please try again or contact support.';
  }
}
