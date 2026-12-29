import { useEffect } from 'react';
import { Heading } from 'ui/data';
import { Button } from 'ui/forms';
import { notShownSections, shownSections, VIEW_MILLISECONDS, VIEW_MINUTES } from './scan';

export function CareView({ name, onClose }: { name: string; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, VIEW_MILLISECONDS);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <section aria-labelledby="care-view-title" className="card">
      <Heading level={2} id="care-view-title">Care view for {name}</Heading>
      <p>This view closes by itself after {VIEW_MINUTES} minutes.</p>
      <p>These sections are not filled in yet. An empty list does not mean nothing is recorded.</p>
      <Heading level={3}>Shown</Heading>
      <ul aria-label="Sections shown">
        {shownSections.map((section) => (
          <li key={section.key}>{section.label}</li>
        ))}
      </ul>
      <Heading level={3}>Not shown</Heading>
      <ul aria-label="Sections not shown">
        {notShownSections.map((section) => (
          <li key={section.key}>{section.label}</li>
        ))}
      </ul>
      <Button onClick={onClose}>Close the view</Button>
    </section>
  );
}
