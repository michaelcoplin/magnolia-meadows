// Vitest setup: extend expect with jest-dom matchers (toBeInTheDocument, etc.)
import '@testing-library/jest-dom/vitest'

// jsdom has no canvas; the signature pad skips drawing when there is no 2D context.
HTMLCanvasElement.prototype.getContext = () => null
