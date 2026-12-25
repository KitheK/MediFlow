import React from 'react';

// For pages whose server side hasn't been built yet.
export const SampleDataNotice: React.FC<{ what: string }> = ({ what }) => (
  <p role="note" className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-800">
    <strong>Sample data.</strong> The server can't store {what} yet, so these rows are made up
    and changes can't be saved.
  </p>
);
