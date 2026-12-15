from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from apps.core.models import gen_id
from apps.core.money import q2, to_decimal
from apps.finance.models import AccountingAccount, AccountingEntry, AccountingEntryLine, AccountingPeriod


DEFAULT_CHART_OF_ACCOUNTS = [
    ('101100', 'Caisse Principale', 'ASSET'),
    ('111100', 'Compte Bancaire Principal', 'ASSET'),
    ('4110', 'Clients & Créances', 'ASSET'),
    ('4010', 'Fournisseurs & Comptes à payer', 'LIABILITY'),
    ('401000', 'Ventes de Marchandises', 'REVENUE'),
    ('241000', 'TCA Collectée', 'LIABILITY'),
    ('601000', 'Achats & Frais Généraux', 'EXPENSE'),
    ('5711', 'Trésorerie & Caisse Dépenses', 'ASSET'),
]


class PeriodClosedError(Exception):
    def __init__(self, period):
        self.period = period
        super().__init__(f'Période {period.code} clôturée.')


class AccountingDomainError(Exception):
    def __init__(self, code: str, detail: str, http_status: int = 400):
        self.code = code
        self.detail = detail
        self.http_status = http_status
        super().__init__(detail)


def ensure_default_accounts(org) -> list[AccountingAccount]:
    accounts = []
    for code, name, acc_cls in DEFAULT_CHART_OF_ACCOUNTS:
        acc, _ = AccountingAccount.objects.get_or_create(
            organization=org,
            code=code,
            defaults={
                'id': gen_id('acc'),
                'name': name,
                'account_class': acc_cls,
                'currency': org.base_currency,
                'balance': Decimal('0.00'),
                'is_active': True,
            },
        )
        accounts.append(acc)
    return accounts


def ensure_period_open(org, date_str: str):
    dkey = str(date_str or '')[:10]
    return AccountingPeriod.objects.filter(
        organization=org,
        status='CLOSED',
        start_date__lte=dkey,
        end_date__gte=dkey,
    ).first()


def apply_account_line_balance(account: AccountingAccount, debit: Decimal, credit: Decimal) -> None:
    is_debit_normal = account.account_class in ('ASSET', 'EXPENSE')
    delta = (debit - credit) if is_debit_normal else (credit - debit)
    account.balance = q2(to_decimal(account.balance) + delta)
    account.save(update_fields=['balance'])


def _unique_entry_number(org, prefix: str, now) -> str:
    base = f"{prefix}-{now.strftime('%y%m%d%H%M%S')}"
    candidate = f"{base}-{gen_id('n')[-4:].upper()}"
    while AccountingEntry.objects.filter(organization=org, entry_number=candidate).exists():
        candidate = f"{base}-{gen_id('n')[-4:].upper()}"
    return candidate


def post_balanced_entry(
    org,
    journal_code: str,
    reference: str,
    description: str,
    lines: list[tuple[str, str, Decimal, Decimal]],
    posted_by: str,
    currency: str | None = None,
    entry_prefix: str = 'ECR',
    posted_at=None,
    entry_status: str = 'POSTED',
    check_period: bool = True,
) -> AccountingEntry:
    now = posted_at or timezone.now()
    if check_period and entry_status == 'POSTED':
        closed = ensure_period_open(org, now.date().isoformat())
        if closed:
            raise PeriodClosedError(closed)

    clean_lines: list[tuple[str, str, Decimal, Decimal]] = []
    total_d = Decimal('0.00')
    total_c = Decimal('0.00')
    for code, name, d_raw, c_raw in lines:
        d = q2(to_decimal(d_raw))
        c = q2(to_decimal(c_raw))
        if d == 0 and c == 0:
            continue
        if d < 0 or c < 0 or (d > 0 and c > 0):
            raise AccountingDomainError('INVALID_LINE', f'Ligne comptable {code} invalide.', 400)
        total_d += d
        total_c += c
        clean_lines.append((code, name, d, c))

    if total_d <= 0 or total_d != total_c or len(clean_lines) < 2:
        raise AccountingDomainError('UNBALANCED_ENTRY', 'Écriture déséquilibrée (Débit ≠ Crédit).', 400)

    ensure_default_accounts(org)

    with transaction.atomic():
        org_accs = {
            a.code: a
            for a in AccountingAccount.objects.select_for_update().filter(organization=org)
        }
        entry = AccountingEntry.objects.create(
            id=gen_id('ae'),
            entry_number=_unique_entry_number(org, entry_prefix, now),
            organization=org,
            journal_code=journal_code,
            reference=reference,
            description=description,
            currency=currency or org.base_currency,
            total_debit=total_d,
            total_credit=total_c,
            status=entry_status,
            posted_at=now,
            posted_by=posted_by,
        )
        for code, name, d, c in clean_lines:
            acc = org_accs.get(code)
            AccountingEntryLine.objects.create(
                entry=entry,
                account_code=code,
                account_name=acc.name if acc else name,
                debit=d,
                credit=c,
            )
            if acc and entry_status == 'POSTED':
                apply_account_line_balance(acc, d, c)
    return entry
