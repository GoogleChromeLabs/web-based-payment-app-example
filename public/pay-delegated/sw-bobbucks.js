/*
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
'use strict';

const WINDOW_URL = 'https://bobbucks.dev/pay-delegated/';

const CAN_MAKE_PAYMENT_EVENT = 'canmakepayment';
const PAYMENT_REQUEST_EVENT = 'paymentrequest';
const MESSAGE_EVENT = 'message';

const MSG_PING = 'ping';
const MSG_APP_WINDOW_READY = 'payment_app_window_ready';
const MSG_CHANGE_SHIPPING_ADDRESS = 'change_shipping_address';
const MSG_CHANGE_SHIPPING_OPTION = 'change_shipping_option';
const MSG_SUBMIT_PAYMENT = 'submit_payment';
const MSG_CANCEL_PAYMENT = 'cancel_payment';

// We can only handle one payment request at a time.
const currentPayment = {
  paymentRequestEvent: null,
  resolver: null,
};

function clearCurrentPayment() {
  currentPayment.paymentRequestEvent = null;
  currentPayment.resolver = null;
}

function resolveCurrentPayment(response) {
  const resolver = currentPayment.resolver;
  clearCurrentPayment();
  if (resolver) {
    resolver.resolve(response);
  }
}

function rejectCurrentPayment(reason) {
  const resolver = currentPayment.resolver;
  clearCurrentPayment();
  if (resolver) {
    resolver.reject(reason);
  }
}

function serializeAmount(amount) {
  if (!amount) {
    return null;
  }
  return {
    currency: amount.currency,
    value: amount.value,
  };
}

function serializeShippingOptions(options) {
  if (!Array.isArray(options)) {
    return [];
  }
  return options.map((option) => ({
    id: option.id,
    label: option.label,
    amount: serializeAmount(option.amount),
    selected: Boolean(option.selected),
  }));
}

function serializePaymentOptions(options) {
  if (!options) {
    return {requestShipping: false};
  }
  return {
    requestPayerName: Boolean(options.requestPayerName),
    requestPayerEmail: Boolean(options.requestPayerEmail),
    requestPayerPhone: Boolean(options.requestPayerPhone),
    requestShipping: Boolean(options.requestShipping),
    shippingType: options.shippingType || 'shipping',
  };
}

function serializeDetailsUpdate(update) {
  if (!update) {
    return null;
  }
  const serialized = {};
  if (update.total) {
    serialized.total = serializeAmount(update.total);
  }
  if (Array.isArray(update.shippingOptions)) {
    serialized.shippingOptions =
        serializeShippingOptions(update.shippingOptions);
  }
  if (typeof update.error === 'string') {
    serialized.error = update.error;
  }
  if (update.shippingAddressErrors) {
    serialized.shippingAddressErrors = update.shippingAddressErrors;
  }
  return serialized;
}

self.addEventListener(CAN_MAKE_PAYMENT_EVENT, (e) => {
  e.respondWith(true);
});

self.addEventListener(PAYMENT_REQUEST_EVENT, async (e) => {
  rejectCurrentPayment(new Error('Replaced by a new payment request'));

  currentPayment.paymentRequestEvent = e;
  currentPayment.resolver = Promise.withResolvers();
  e.respondWith(currentPayment.resolver.promise);

  try {
    const windowClient = await e.openWindow(WINDOW_URL);
    if (windowClient === null) {
      rejectCurrentPayment('Failed to open window');
    }
  } catch (err) {
    rejectCurrentPayment(err);
  }
});

async function handleMessage(e, event) {
  const message = e.data;
  const reply = (payload) => {
    if (e.source) {
      e.source.postMessage(payload);
    }
  };

  try {
    switch (message.type) {
      case MSG_APP_WINDOW_READY:
        reply({
          type: 'payment_request',
          total: serializeAmount(event.total),
          methodData: event.methodData,
          paymentOptions: serializePaymentOptions(event.paymentOptions),
          shippingOptions: serializeShippingOptions(event.shippingOptions),
        });
        return;
      case MSG_CHANGE_SHIPPING_ADDRESS: {
        const update = await event.changeShippingAddress(
            message.shippingAddress);
        reply({
          type: 'payment_details_updated',
          update: serializeDetailsUpdate(update),
        });
        return;
      }
      case MSG_CHANGE_SHIPPING_OPTION: {
        // Chromium validates shippingOption against the initial request's
        // shippingOptions rather than options returned from updateWith():
        // https://crbug.com/595542613
        // https://github.com/w3c/web-based-payment-handler/issues/435
        const update = await event.changeShippingOption(message.shippingOption);
        reply({
          type: 'payment_details_updated',
          update: serializeDetailsUpdate(update),
        });
        return;
      }
      case MSG_SUBMIT_PAYMENT:
        resolveCurrentPayment(message.response);
        return;
      case MSG_CANCEL_PAYMENT:
        rejectCurrentPayment('The payment request is cancelled by user');
        return;
    }
  } catch (err) {
    reply({
      type: 'error',
      message: err && err.message ? err.message : String(err),
    });
  }
}

self.addEventListener(MESSAGE_EVENT, (e) => {
  const event = currentPayment.paymentRequestEvent;
  if (!event || !currentPayment.resolver || !e.data ||
      e.data.type === MSG_PING) {
    return;
  }
  e.waitUntil(handleMessage(e, event));
});
