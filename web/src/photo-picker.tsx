import { useState } from 'react';
import type { DragEvent, RefObject } from 'react';

import { photoTypes } from '../../domain/contracts.js';

export function PhotoPicker({
  type,
  busy,
  photoInput,
  selectedPhoto,
  errorId,
  invalid,
  onSelect,
  onDropFile,
  onRemove,
}: {
  type: 'lost' | 'found';
  busy: boolean;
  photoInput: RefObject<HTMLInputElement | null>;
  selectedPhoto?: File | undefined;
  errorId?: string | undefined;
  invalid: boolean;
  onSelect: (file?: File) => void;
  onDropFile: (file: File) => void;
  onRemove: () => void;
}) {
  const [dragging, setDragging] = useState(false);

  function dropPhoto(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (busy || !file) return;
    onDropFile(file);
  }

  const describedBy = [
    'photo-hint',
    selectedPhoto ? 'photo-selection' : undefined,
    errorId,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="field">
      <label htmlFor="photo">
        Photo {type === 'lost' && <span className="optional">(optional)</span>}
      </label>
      <div
        className="photo-drop"
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!busy && event.dataTransfer.types.includes('Files')) {
            event.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={dropPhoto}
      >
        <input
          id="photo"
          name="photo"
          type="file"
          ref={photoInput}
          required={type === 'found'}
          accept={photoTypes.join(',')}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(event) => onSelect(event.currentTarget.files?.[0])}
        />
        <span aria-hidden="true" className="photo-symbol">
          ↑
        </span>
        <span aria-hidden="true">
          {selectedPhoto ? 'Replace photo' : 'Choose a photo or drop it here'}
        </span>
      </div>
      {selectedPhoto && (
        <div className="photo-selection">
          <span id="photo-selection">{selectedPhoto.name}</span>
          <button className="text-button" type="button" onClick={onRemove}>
            Remove photo
          </button>
        </div>
      )}
      <p className="hint" id="photo-hint">
        JPEG, PNG or WebP up to 4 MB.
      </p>
    </div>
  );
}
