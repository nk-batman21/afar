import { Show, createSignal } from "solid-js";

import { canPairHere, openPairing, readPairingLink, type PairingAddress } from "../app/pairing-link";
import { t } from "../i18n";
import { Icon } from "./Icon";
import { PairElsewhere } from "./PairElsewhere";
import "../styles/new-session.css";

/**
 * A pairing link pasted in. It goes the scanner's way exactly
 * (app/pairing-link.ts): any computer's link pairs here, and the code still has
 * to be typed on the computer.
 */
export function PairLinkForm(props: { goLabel: string; isFocused?: boolean }) {
  const [link, setLink] = createSignal("");
  const [isWrong, setWrong] = createSignal(false);

  const [isAsking, setAsking] = createSignal(false);
  const [elsewhere, setElsewhere] = createSignal<PairingAddress>();

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const found = readPairingLink(link());
    if (!found) return void setWrong(true);
    setAsking(true);
    const isHere = await canPairHere(found);
    setAsking(false);
    if (isHere) openPairing(found.fragment);
    else setElsewhere(found);
  };

  return (
    <>
      <form class="pair-link" onSubmit={event => void submit(event)}>
        <input
          ref={el => props.isFocused && queueMicrotask(() => el.focus())}
          class="np-input"
          type="url"
          inputmode="url"
          autocomplete="off"
          spellcheck={false}
          placeholder={t("computer.linkField")}
          aria-label={t("computer.linkField")}
          aria-invalid={isWrong()}
          value={link()}
          onInput={event => {
            setLink(event.currentTarget.value);
            setWrong(false);
            setElsewhere(undefined);
          }}
        />
        <button class="np-go" type="submit" aria-label={props.goLabel} disabled={!link().trim() || isAsking()}>
          <Icon name="arrowRight" size={18} />
        </button>
      </form>
      <Show when={elsewhere()}>{found => <PairElsewhere link={found()} />}</Show>
      <Show when={isWrong()}>
        <p class="np-note warn" role="alert">{t("computer.linkWrong")}</p>
      </Show>
    </>
  );
}
