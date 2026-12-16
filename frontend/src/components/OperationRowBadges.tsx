import React from "react";

const KASPI_BANK_RE = /каспи|kaspi/i;

export function isKaspiBank(bank?: string | null): boolean {
  return Boolean(bank && KASPI_BANK_RE.test(bank));
}

export const OperationTypeIcon: React.FC<{ isIncome: boolean }> = ({
  isIncome,
}) => {
  const color = isIncome ? "green" : "red";
  const iconSrc = isIncome
    ? "/icons/operation-plus.svg"
    : "/icons/operation-minus.svg";

  return (
    <div
      className={`operation-row__icon operation-row__icon--${color}`}
      aria-hidden="true"
    >
      <img
        src={iconSrc}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="operation-row__icon-img"
      />
    </div>
  );
};

export const KaspiBankCenterBadge: React.FC<{ bank?: string | null }> = ({
  bank,
}) => {
  if (!isKaspiBank(bank)) {
    return null;
  }

  return (
    <div className="operation-row__center-logo" aria-hidden="true">
      <img
        src="/kaspi-logo.png"
        alt="Kaspi Bank"
        width={280}
        height={58}
        loading="lazy"
        decoding="async"
        className="operation-row__kaspi-img"
      />
    </div>
  );
};
