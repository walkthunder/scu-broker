function withDefaults(element, binding) {
  const normalize = (value) => {
    if (!value) return value;
    const options = typeof value === 'object' ? value : {};
    const customSpinner = options.spinner || options.svg;
    const hasSpinnerAttribute =
      element.hasAttribute('element-loading-spinner') || element.hasAttribute('element-loading-svg');
    const customClass =
      options.customClass || (customSpinner || hasSpinnerAttribute ? 'app-loading-custom' : 'app-loading-logo');
    const background =
      options.background ||
      element.getAttribute('element-loading-background') ||
      'rgba(255, 255, 255, 0.78)';

    return { ...options, background, customClass };
  };

  return {
    ...binding,
    value: normalize(binding.value),
    oldValue: normalize(binding.oldValue),
  };
}

export function vAppLoading(elementPlusDirective) {
  return {
    mounted(element, binding) {
      elementPlusDirective.mounted(element, withDefaults(element, binding));
    },
    updated(element, binding) {
      elementPlusDirective.updated(element, withDefaults(element, binding));
    },
    unmounted(element, binding) {
      elementPlusDirective.unmounted(element, withDefaults(element, binding));
    },
  };
}
