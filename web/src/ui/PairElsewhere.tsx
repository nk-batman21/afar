import type { PairingAddress } from "../app/pairing-link";
import { t } from "../i18n";
import { Icon } from "./Icon";

/** A computer whose relay does not let this app in (an Afar from before 0.1.8 there): why, and its own address to pair at. */
export function PairElsewhere(props: { link: PairingAddress }) {
  return (
    <div class="pair-elsewhere" role="status">
      <p>{t("scan.elsewhere", { computer: props.link.computer, host: props.link.host })}</p>
      <a class="cta" href={props.link.href}>
        <Icon name="globe" size={17} />
        {t("scan.openElsewhere")}
      </a>
    </div>
  );
}
