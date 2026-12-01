/** @type {import('stylelint').Config} */
export default {
    extends: "stylelint-config-standard",
    rules: {
        // The ids and classes are used by the script and the template, with underscores
        "selector-class-pattern": null,
        "selector-id-pattern": null,
    },
};
