async function sendOTP(phoneNumber, otp) {
  try {
    console.log(`[SMS Service] OTP for ${phoneNumber}: ${otp}`);
    console.log(`[SMS Service] In production, this should send SMS to: ${phoneNumber}`);

    return {
      success: true,
      messageId: `dev-${Date.now()}`,
      note: 'Development mode: OTP logged to console. Configure SMS service for production.',
    };
  } catch (error) {
    console.error('SMS sending failed:', error);
    return {
      success: false,
      error: error.message || 'Failed to send SMS',
    };
  }
}

function formatPhoneNumber(phoneNumber) {
  let cleaned = phoneNumber.replace(/\D/g, '');

  if (!cleaned.startsWith('+')) {
    if (!cleaned.startsWith('1') && cleaned.length === 10) {
      cleaned = '1' + cleaned;
    }
    cleaned = '+' + cleaned;
  }

  return cleaned;
}

module.exports = {
  sendOTP,
  formatPhoneNumber,
};

