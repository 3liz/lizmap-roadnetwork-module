import js from "@eslint/js";
import jsdoc from "eslint-plugin-jsdoc";

export default [
    js.configs.recommended,
    jsdoc.configs['flat/recommended'],
    {
        plugins: {
            jsdoc,
        },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "script",
            globals: {
                // Lizmap Web Client
                lizMap: "readonly",
                lizDict: "readonly",
                lizUrls: "readonly",
                OpenLayers: "readonly",
                // Configuration of the Lizmap actions of the project
                actionConfig: "readonly",
                $: "readonly",
                jQuery: "readonly",
                // Configuration of the module, given by the PHP listener
                roadNetworkConfig: "readonly",
                // Browser
                window: "readonly",
                document: "readonly",
                navigator: "readonly",
                console: "readonly",
                fetch: "readonly",
                confirm: "readonly",
                URL: "readonly",
                HTMLElement: "readonly",
                HTMLFormElement: "readonly",
                HTMLInputElement: "readonly",
                HTMLSelectElement: "readonly",
                Event: "readonly",
                setTimeout: "readonly",
                clearTimeout: "readonly",
                setInterval: "readonly",
                clearInterval: "readonly",
            },
        },
        rules: {
            "indent": ["error", 4, {
                "SwitchCase": 1,
                "ignoredNodes": ["TemplateLiteral *"],
            }],
            "jsdoc/require-description": "warn",
            // The parameters of the event handlers are often not used
            "no-unused-vars": ["error", {"args": "none"}],
        },
    },
    {
        // Playwright tests are ES modules running in Node.js
        files: ["tests/e2e/**/*.js"],
        languageOptions: {
            sourceType: "module",
            globals: {
                process: "readonly",
            },
        },
    },
];
