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
(function() {
  'use strict';

  const BOBBUCKS_METHOD_URL = 'https://bobbucks.dev/pay-delegated';
  const PING_INTERVAL_MS = 60000;

  const MSG_PING = 'ping';
  const MSG_APP_WINDOW_READY = 'payment_app_window_ready';
  const MSG_CHANGE_SHIPPING_ADDRESS = 'change_shipping_address';
  const MSG_CHANGE_SHIPPING_OPTION = 'change_shipping_option';
  const MSG_SUBMIT_PAYMENT = 'submit_payment';
  const MSG_CANCEL_PAYMENT = 'cancel_payment';

  const SAMPLE_ADDRESSES = [
    {
      id: 'us',
      label: 'Dana A. (United States)',
      summary: '123 Main St, Mountain View, CA 94043, US',
      address: {
        country: 'US',
        addressLine: ['123 Main St'],
        region: 'CA',
        city: 'Mountain View',
        dependentLocality: '',
        postalCode: '94043',
        sortingCode: '',
        organization: '',
        recipient: 'Dana A.',
        phone: '+1 650-555-0100',
      },
    },
    {
      id: 'ca',
      label: 'Dana A. (Canada)',
      summary: '456 Maple Ave, Toronto, ON M4B 1B3, CA',
      address: {
        country: 'CA',
        addressLine: ['456 Maple Ave'],
        region: 'ON',
        city: 'Toronto',
        dependentLocality: '',
        postalCode: 'M4B 1B3',
        sortingCode: '',
        organization: '',
        recipient: 'Dana A.',
        phone: '+1 416-555-0100',
      },
    },
  ];

  const SAMPLE_INSTRUMENTS = [
    {
      id: 'balance',
      label: 'BobBucks balance',
      meta: 'Available balance: $50.00',
    },
    {
      id: 'card',
      label: 'BobBucks card \u2022\u2022\u2022\u2022 1234',
      meta: 'Expires 09/29',
    },
  ];

  const state = {
    client: null,
    total: null,
    methodData: [],
    requestShipping: false,
    shippingOptions: [],
    selectedAddressId: SAMPLE_ADDRESSES[0].id,
    selectedShippingOptionId: null,
    selectedInstrumentId: SAMPLE_INSTRUMENTS[0].id,
    error: '',
    pendingUpdateType: null,
  };

  function formatAmount(amount) {
    if (!amount) {
      return '';
    }
    return `${amount.currency} ${amount.value}`;
  }

  function getSelectedAddress() {
    return SAMPLE_ADDRESSES.find((a) => a.id === state.selectedAddressId);
  }

  function getSelectedInstrument() {
    return SAMPLE_INSTRUMENTS.find((i) => i.id === state.selectedInstrumentId);
  }

  function pickSelectedShippingOptionId(options) {
    if (!options.length) {
      return null;
    }
    const selected = options.find((option) => option.selected) || options[0];
    return selected.id;
  }

  function createRadioOption({
    name, value, checked, disabled, title, meta, price, onChange,
  }) {
    const label = document.createElement('label');
    label.className = 'list-group-item' +
        (checked ? ' active' : '') +
        (disabled ? ' disabled' : '');

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.checked = checked;
    input.disabled = Boolean(disabled);
    input.addEventListener('change', onChange);
    label.appendChild(input);

    const body = document.createElement('span');
    body.className = 'option-body';

    const titleEl = document.createElement('span');
    titleEl.className = 'option-title';
    titleEl.textContent = title;
    body.appendChild(titleEl);

    if (meta) {
      const metaEl = document.createElement('span');
      metaEl.className = 'option-meta';
      metaEl.style.color = checked ? 'inherit' : '';
      metaEl.textContent = meta;
      body.appendChild(metaEl);
    }

    label.appendChild(body);

    if (price) {
      const priceEl = document.createElement('span');
      priceEl.className = 'option-price';
      priceEl.textContent = price;
      label.appendChild(priceEl);
    }

    return label;
  }

  function render() {
    const totalEl = document.getElementById('order-total');
    const formattedTotal = formatAmount(state.total);
    totalEl.textContent = formattedTotal;

    const errorEl = document.getElementById('error-banner');
    errorEl.textContent = state.error;
    errorEl.style.display = state.error ? 'block' : 'none';

    const isUpdating = state.pendingUpdateType !== null;
    const addressSection = document.getElementById('shipping-address-section');
    const optionSection = document.getElementById('shipping-option-section');
    addressSection.style.display = state.requestShipping ? 'block' : 'none';
    optionSection.style.display = state.requestShipping ? 'block' : 'none';

    if (state.requestShipping) {
      const addressList = document.getElementById('shipping-address-list');
      addressList.replaceChildren(...SAMPLE_ADDRESSES.map((entry) =>
        createRadioOption({
          name: 'shipping-address',
          value: entry.id,
          checked: entry.id === state.selectedAddressId,
          disabled: isUpdating,
          title: entry.label,
          meta: entry.summary,
          onChange: () => selectAddress(entry.id),
        })));

      const optionList = document.getElementById('shipping-option-list');
      if (state.shippingOptions.length) {
        optionList.replaceChildren(...state.shippingOptions.map((option) =>
          createRadioOption({
            name: 'shipping-option',
            value: option.id,
            checked: option.id === state.selectedShippingOptionId,
            disabled: isUpdating,
            title: option.label,
            price: formatAmount(option.amount),
            onChange: () => selectShippingOption(option.id),
          })));
      } else {
        const empty = document.createElement('div');
        empty.className = 'list-group-item text-muted';
        empty.textContent = isUpdating ?
            'Loading shipping options...' :
            'No shipping options available.';
        optionList.replaceChildren(empty);
      }
    }

    const instrumentList = document.getElementById('payment-instrument-list');
    instrumentList.replaceChildren(...SAMPLE_INSTRUMENTS.map((instrument) =>
      createRadioOption({
        name: 'payment-instrument',
        value: instrument.id,
        checked: instrument.id === state.selectedInstrumentId,
        title: instrument.label,
        meta: instrument.meta,
        onChange: () => {
          state.selectedInstrumentId = instrument.id;
          render();
        },
      })));

    const payBtn = document.getElementById('pay');
    payBtn.textContent = formattedTotal ? `Pay ${formattedTotal}` : 'Pay';
    payBtn.disabled = !state.client || isUpdating || Boolean(state.error) ||
        (state.requestShipping && state.selectedShippingOptionId === null);

    document.getElementById('details').textContent = JSON.stringify({
      total: state.total,
      methodData: state.methodData,
      requestShipping: state.requestShipping,
      shippingOptions: state.shippingOptions,
      selectedAddress: state.requestShipping ?
          getSelectedAddress().address : undefined,
      selectedShippingOption: state.requestShipping ?
          state.selectedShippingOptionId : undefined,
      selectedInstrument: getSelectedInstrument().label,
    }, null, 2);
  }

  function postToServiceWorker(message) {
    if (state.client) {
      state.client.postMessage(message);
    }
  }

  function requestUpdate(payload) {
    if (!state.client || state.pendingUpdateType !== null) {
      return;
    }
    state.pendingUpdateType = payload.type;
    state.error = '';
    render();
    postToServiceWorker(payload);
  }

  function selectAddress(addressId) {
    state.selectedAddressId = addressId;
    requestUpdate({
      type: MSG_CHANGE_SHIPPING_ADDRESS,
      shippingAddress: getSelectedAddress().address,
    });
  }

  function selectShippingOption(optionId) {
    state.selectedShippingOptionId = optionId;
    requestUpdate({
      type: MSG_CHANGE_SHIPPING_OPTION,
      shippingOption: optionId,
    });
  }

  function formatAddressErrors(addressErrors) {
    if (!addressErrors || typeof addressErrors !== 'object') {
      return '';
    }
    return Object.values(addressErrors).filter(Boolean).join(' ');
  }

  function handleServiceWorkerMessage(e) {
    state.client = e.source;
    const message = e.data;
    if (!message || !message.type) {
      return;
    }

    if (message.type === 'payment_request') {
      state.total = message.total;
      state.methodData = message.methodData || [];
      state.requestShipping = Boolean(
          message.paymentOptions && message.paymentOptions.requestShipping);
      state.shippingOptions = message.shippingOptions || [];
      state.selectedShippingOptionId =
          pickSelectedShippingOptionId(state.shippingOptions);
      state.pendingUpdateType = null;
      state.error = '';
      render();
      if (state.requestShipping) {
        selectAddress(state.selectedAddressId);
      }
      return;
    }

    const updateType = state.pendingUpdateType;
    state.pendingUpdateType = null;

    if (message.type === 'payment_details_updated') {
      const update = message.update;
      if (update) {
        if (update.total) {
          state.total = update.total;
        }
        if (Array.isArray(update.shippingOptions)) {
          state.shippingOptions = update.shippingOptions;
          const preserveSelection =
              updateType === MSG_CHANGE_SHIPPING_OPTION &&
              state.shippingOptions.some(
                  (option) => option.id === state.selectedShippingOptionId);
          if (!preserveSelection) {
            state.selectedShippingOptionId =
                pickSelectedShippingOptionId(state.shippingOptions);
          }
        }
        state.error = update.error ||
            formatAddressErrors(update.shippingAddressErrors);
      }
      render();
      return;
    }

    if (message.type === 'error') {
      state.error = message.message || 'Unable to update payment details.';
      render();
    }
  }

  function submitPayment() {
    if (!state.client || state.pendingUpdateType !== null) {
      return;
    }
    const response = {
      methodName: BOBBUCKS_METHOD_URL,
      details: {
        bobbucks_token_id: 'ABCDEADBEEF',
        instrument: getSelectedInstrument().label,
        message: 'Thanks for using BobBucks!',
      },
    };
    if (state.requestShipping) {
      response.shippingAddress = getSelectedAddress().address;
      if (state.selectedShippingOptionId !== null) {
        response.shippingOption = state.selectedShippingOptionId;
      }
    }
    postToServiceWorker({type: MSG_SUBMIT_PAYMENT, response});
  }

  function cancelPayment() {
    postToServiceWorker({type: MSG_CANCEL_PAYMENT});
  }

  function init() {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener(
          'message', handleServiceWorkerMessage);
      navigator.serviceWorker.controller.postMessage(
          {type: MSG_APP_WINDOW_READY});
      setInterval(() => {
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({type: MSG_PING});
        }
      }, PING_INTERVAL_MS);
    } else {
      console.warn(
          'Service Worker controller not active. Running in standalone mode.');
      render();
    }

    document.getElementById('pay').addEventListener('click', submitPayment);
    document.getElementById('cancel').addEventListener('click', cancelPayment);
  }

  init();
})();
