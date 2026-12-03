import React from "react";
import CoworkRoomMockup from "./CoworkRoomMockup";
import "./public-explanation-graphics.css";

export const CommitmentRoomProgressGraphic = () => (
  <figure id="hiw-journey-visual" data-testid="hiw-journey-visual" className="ups-explainer ups-explainer--journey mb-14">
    <div className="ups-product-journey" role="group" aria-label="Illustrative product example: start a Sprint, choose a Commitment, work solo or optionally in a Room with Pro, then record, recover, and repeat.">
      <article className="ups-example-note">
        <span className="ups-example-step">01 / Before</span>
        <h3>Start a Sprint</h3>
        <p>Then choose a Commitment. Example: send the client plan.</p>
        <span className="ups-note-rule" aria-hidden="true" />
        <span className="ups-note-rule ups-note-rule--short" aria-hidden="true" />
      </article>
      <div className="ups-example-room">
        <span className="ups-example-step">02 / During</span>
        <p>Work solo, or join a Room or invite others with Pro.</p>
        <CoworkRoomMockup />
      </div>
      <article className="ups-example-note ups-example-note--result">
        <span className="ups-example-step">03 / After</span>
        <h3>Record what happened</h3>
        <p>Save the Sprint. Mark the Commitment done only when it is finished. Recover, then repeat.</p>
        <span className="ups-result-check" aria-hidden="true" />
      </article>
    </div>
    <figcaption>Illustrative product example. Names, Commitments and progress shown in the Room are sample content, not live member activity.</figcaption>
  </figure>
);

export const FocusRecoveryGraphic = () => (
  <figure id="method-cycle-visual" data-testid="method-cycle-visual" className="ups-explainer ups-explainer--cycle">
    <div className="ups-cycle-diagram" role="img" aria-label="One 90-minute cycle: up to 75 minutes of focused work followed by 15 minutes of recovery.">
      <div className="ups-cycle-clock">
        <span className="ups-clock-label">ONE CYCLE</span>
        <strong>90</strong>
        <span className="ups-clock-unit">minutes</span>
      </div>
      <div className="ups-cycle-track">
        <div className="ups-cycle-segment ups-cycle-segment--focus">
          <span className="ups-segment-duration">Up to 75 min</span>
          <strong>Focused work</strong>
          <span className="ups-segment-detail">Stay with one Commitment</span>
        </div>
        <div className="ups-cycle-segment ups-cycle-segment--recovery">
          <span className="ups-segment-duration">15 min</span>
          <strong>Recovery</strong>
          <span className="ups-segment-detail">Step away from the screen</span>
        </div>
        <span className="ups-cycle-return" aria-hidden="true">Then choose whether to begin again</span>
      </div>
    </div>
    <figcaption>A practical rhythm, not a measure of how much work you should get done.</figcaption>
  </figure>
);

export const FocusTogetherGraphic = () => (
  <figure id="science-evidence-visual" data-testid="science-evidence-visual" className="ups-explainer ups-explainer--together">
    <div className="ups-together-diagram" role="img" aria-label="A person protects a focused work block, takes a real recovery break, and can work in quiet company alongside others.">
      <div className="ups-together-step">
        <span className="ups-together-symbol ups-together-symbol--focus" aria-hidden="true">
          <i /><i /><i />
        </span>
        <strong>Protected focus</strong>
        <span>One Commitment. Protected time.</span>
      </div>
      <span className="ups-together-line" aria-hidden="true" />
      <div className="ups-together-step">
        <span className="ups-together-symbol ups-together-symbol--rest" aria-hidden="true">
          <i /><i />
        </span>
        <strong>Real recovery</strong>
        <span>Pause before the next block</span>
      </div>
      <span className="ups-together-line" aria-hidden="true" />
      <div className="ups-together-step">
        <span className="ups-together-symbol ups-together-symbol--people" aria-hidden="true">
          <i /><i /><i />
        </span>
        <strong>Quiet company</strong>
        <span>Others are working on their own tasks</span>
      </div>
    </div>
    <figcaption>A simple structure for doing meaningful work without doing it alone.</figcaption>
  </figure>
);
