/** @type {import('tailwindcss').Config} */
module.exports = {
    darkMode: ["class"],
    content: [
        "./src/**/*.{js,jsx,ts,tsx}",
        "./public/index.html"
    ],
    theme: {
        extend: {
            fontFamily: {
                // Shared product type system.
                heading: ['var(--font-heading)'],
                body: ['var(--font-body)'],
                sans: ['var(--font-body)'],
                mono: ['var(--font-mono)'],
                serif: ['var(--font-heading)'],
                display: ['var(--font-display)'],
            },
            fontSize: {
                'timer': ['4.5rem', { lineHeight: '4.5rem', fontWeight: '500' }],
                'display': ['2.5rem', { lineHeight: '2.75rem', fontWeight: '600' }],
                'page-title': ['1.75rem', { lineHeight: '2.125rem', fontWeight: '600' }],
                'section-title': ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
                'card-title': ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
                'section-label': ['0.75rem', { lineHeight: '1rem', fontWeight: '500' }],
                'body-large': ['1rem', { lineHeight: '1.5rem', fontWeight: '400' }],
                'body-default': ['1rem', { lineHeight: '1.5rem', fontWeight: '400' }],
                'body-small': ['0.875rem', { lineHeight: '1.25rem', fontWeight: '400' }],
                'caption': ['0.75rem', { lineHeight: '1rem', fontWeight: '400' }],
                'stat-number': ['2.5rem', { lineHeight: '2.75rem', fontWeight: '600' }],
            },
            borderRadius: {
                'sm': '6px',
                'md': '10px',
                'lg': '16px',
                'xl': '16px',
                '2xl': '16px',
                'full': '9999px',
            },
            colors: {
                // Semantic ink and surfaces are brand-independent.
                ink: 'var(--ink)',
                'ink-2': 'var(--ink-2)',
                'ink-3': 'var(--ink-3)',
                line: 'var(--line)',
                paper: 'var(--paper)',
                surface: 'var(--surface)',
                // Status roles use color channels to support opacity modifiers.
                crimson: {
                    DEFAULT: 'rgb(var(--crimson-rgb) / <alpha-value>)',
                    dim: 'rgb(var(--crimson-rgb) / 0.1)',
                },
                // Marketing accent alias, kept until older public screens migrate.
                amber: {
                    DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
                    hover: 'var(--app-action-hover)',
                },
                // Shared primary action. Use bg-app-action, text-app-action,
                // border-app-action, hover:bg-app-action-hover, ring-app-action,
                // and alpha variants like bg-app-action/15, border-app-action/30.
                'app-action': {
                    DEFAULT: 'rgb(var(--app-action-rgb) / <alpha-value>)',
                    hover: 'rgb(var(--app-action-hover-rgb) / <alpha-value>)',
                    dim: 'rgb(var(--app-action-rgb) / 0.1)',
                },
                'app-on-action': 'rgb(var(--app-on-action-rgb) / <alpha-value>)',
                // Theme tokens requiring opacity modifiers use RGB channels rather
                // than arbitrary `var()` values, which Tailwind cannot combine
                // with slash opacity when the variable resolves to hex.
                'status-warning': 'rgb(var(--status-warning-rgb) / <alpha-value>)',
                'status-error': 'rgb(var(--status-error-rgb) / <alpha-value>)',
                'status-recovery': 'rgb(var(--status-recovery-rgb) / <alpha-value>)',
                'status-success': 'rgb(var(--status-success-rgb) / <alpha-value>)',
                'status-info': 'rgb(var(--status-info-rgb) / <alpha-value>)',
                'theme-surface': 'rgb(var(--surface-rgb) / <alpha-value>)',
                'theme-ink': 'rgb(var(--ink-rgb) / <alpha-value>)',
                'theme-border': 'rgb(var(--border-light-rgb) / <alpha-value>)',
                'theme-text-primary': 'rgb(var(--text-primary-rgb) / <alpha-value>)',
                'theme-text-light': 'rgb(var(--text-light-rgb) / <alpha-value>)',
                'theme-section-tint': 'rgb(var(--section-tint-rgb) / <alpha-value>)',
                'theme-bg-primary': 'rgb(var(--bg-primary-rgb) / <alpha-value>)',
                // Official third-party identity colors only.
                google: {
                    blue: '#1A73E8',
                    red: '#EA4335',
                    yellow: '#F9AB00',
                    green: '#0F9D58',
                },
                // Semantic surface palette.
                warm: {
                    bg: 'var(--bg-primary)',
                    section: 'var(--section-tint)',
                    border: 'var(--border-light)',
                },
                // Compatibility utilities use the shared neutral scale, not
                // the retired Material greys. New screens use semantic roles.
                neutral: {
                    900: '#0B0B12',
                    800: '#4A4A5A',
                    700: '#4A4A5A',
                    600: '#6B6B7B',
                    500: '#6B6B7B',
                    400: '#8A8A94',
                    300: '#D6D3CC',
                    200: '#E7E5E0',
                    100: '#F7F6F3',
                    50: '#FFFFFF',
                },
                background: 'hsl(var(--background))',
                foreground: 'hsl(var(--foreground))',
                card: {
                    DEFAULT: 'hsl(var(--card))',
                    foreground: 'hsl(var(--card-foreground))'
                },
                popover: {
                    DEFAULT: 'hsl(var(--popover))',
                    foreground: 'hsl(var(--popover-foreground))'
                },
                primary: {
                    DEFAULT: 'hsl(var(--primary))',
                    foreground: 'hsl(var(--primary-foreground))'
                },
                secondary: {
                    DEFAULT: 'hsl(var(--secondary))',
                    foreground: 'hsl(var(--secondary-foreground))'
                },
                muted: {
                    DEFAULT: 'hsl(var(--muted))',
                    foreground: 'hsl(var(--muted-foreground))'
                },
                accent: {
                    // Preserve the established accent wash semantics while
                    // keeping slash-opacity variants composable from channels.
                    DEFAULT: 'rgb(var(--accent-wash-rgb) / <alpha-value>)',
                    foreground: 'var(--ink)'
                },
                destructive: {
                    DEFAULT: 'hsl(var(--destructive))',
                    foreground: 'hsl(var(--destructive-foreground))'
                },
                border: 'hsl(var(--border))',
                input: 'hsl(var(--input))',
                ring: 'hsl(var(--ring))',
                chart: {
                    '1': 'hsl(var(--chart-1))',
                    '2': 'hsl(var(--chart-2))',
                    '3': 'hsl(var(--chart-3))',
                    '4': 'hsl(var(--chart-4))',
                    '5': 'hsl(var(--chart-5))'
                }
            },
            boxShadow: {
                // Shared shadows stay quiet across light and dark themes.
                'sm': 'none',
                'md': 'var(--shadow-sheet)',
                'lg': 'var(--shadow-sheet)',
                'xl': 'var(--shadow-sheet)',
                '2xl': 'var(--shadow-sheet)',
                'sheet': 'var(--shadow-sheet)',
            },
            spacing: {
                'section-mobile': '4rem',
                'section-desktop': '6rem',
            },
            maxWidth: {
                'content': '80rem',
            },
            keyframes: {
                'accordion-down': {
                    from: { height: '0' },
                    to: { height: 'var(--radix-accordion-content-height)' }
                },
                'accordion-up': {
                    from: { height: 'var(--radix-accordion-content-height)' },
                    to: { height: '0' }
                },
            },
            animation: {
                // Compatibility class for older loading states. Decorative
                // pulsing and shimmer are retired throughout the product.
                'pulse': 'none',
                'ping': 'none',
                'shimmer': 'none',
                'accordion-down': 'accordion-down 0.2s ease-out',
                'accordion-up': 'accordion-up 0.2s ease-out',
            }
        }
    },
    plugins: [require("tailwindcss-animate")],
};
