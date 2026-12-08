import { absentFeatures } from '../../domain/contracts.js';

export function FoundCluesFields() {
  return (
    <fieldset className="clues-group">
      <legend>
        Private ownership clues <span className="optional">(optional)</span>
      </legend>
      <p className="hint" id="clues-hint">
        Add two private details and one feature the item lacks to enable
        automatic ownership verification.
      </p>
      <div className="field">
        <label htmlFor="private-clue-1">Private detail 1</label>
        <input
          id="private-clue-1"
          name="privateClueOne"
          maxLength={200}
          placeholder="e.g. Initials MK on the inner tag"
          aria-describedby="clues-hint"
        />
      </div>
      <div className="field">
        <label htmlFor="private-clue-2">Private detail 2</label>
        <input
          id="private-clue-2"
          name="privateClueTwo"
          maxLength={200}
          placeholder="e.g. Orange keyring in the front pocket"
          aria-describedby="clues-hint"
        />
      </div>
      <div className="field">
        <label htmlFor="absent-feature">Confirmed absent feature</label>
        <select
          id="absent-feature"
          name="absentFeature"
          defaultValue=""
          aria-describedby="clues-hint"
        >
          <option value="">None selected</option>
          {absentFeatures.map((feature) => (
            <option key={feature} value={feature}>
              No {feature}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  );
}
