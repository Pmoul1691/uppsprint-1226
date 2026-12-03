import { Component } from 'react';

export default class OpinlyContentBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 text-[color:var(--text-secondary)]">
          This article could not be displayed. Please refresh the page or return to the blog.
        </div>
      );
    }
    return this.props.children;
  }
}