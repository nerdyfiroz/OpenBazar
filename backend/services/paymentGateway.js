// Payment "verification" at order time.
//
// SECURITY: A self-asserted transaction ID is NEVER proof of payment.
// Any string a buyer types as a bKash/Nagad/Rocket transaction ID used to
// mark orders paid (the old `verified: true` branch for 6+ character IDs
// has been removed). Non-COD orders are always created unpaid
// (status 'pending', isPaid false, paymentStatus 'manual-verification')
// and may only become paid via a provider webhook (or a provider query
// API) that confirms payment for the exact order amount — see
// controllers/paymentController.js handleWebhook. The transaction ID is
// recorded only as a reference for manual verification against the
// provider statement by an admin.
function verifyPayment({ paymentMethod, paymentInfo = {}, orderTotal }) {
  if (!paymentMethod) {
    return { ok: false, message: 'Payment method is required' };
  }

  if (paymentMethod === 'COD') {
    return {
      ok: true,
      provider: 'COD',
      paymentStatus: 'pending',
      verified: false,
      reference: null,
      message: 'Cash on Delivery selected'
    };
  }

  const providerMap = {
    bKash: 'bKash',
    Nagad: 'Nagad',
    Rocket: 'Rocket',
    Card: 'CardGateway'
  };

  // Recorded for manual verification only. Never treated as proof of payment.
  const txId = String(paymentInfo.transactionId || '').trim();

  return {
    ok: true,
    provider: providerMap[paymentMethod] || 'ExternalProvider',
    paymentStatus: 'manual-verification',
    verified: false,
    reference: txId || null,
    message: `${paymentMethod} send-money reference recorded. Order stays unpaid pending manual verification against the provider statement or a provider webhook confirming the exact amount.`,
    amount: Number(orderTotal || 0)
  };
}

module.exports = { verifyPayment };
