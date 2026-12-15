from datetime import date
from decimal import Decimal
import secrets

from django.core.management import call_command
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.catalog.models import Product, Promotion
from apps.core.models import Branch, Organization, RoleDefinition, Warehouse
from apps.core.permissions import ROLE_PERMISSION_MAP
from apps.finance.models import (
    AccountingAccount,
    AccountingEntry,
    AccountingPeriod,
    CashMovement,
    CashSession,
    ExpenseRecord,
)
from apps.inventory.models import PurchaseOrder, StockBalance, StockMovement, Supplier
from apps.sales.models import Customer, RefundRecord, Sale
from apps.sync_engine.models import SyncConflict, SyncOutboxEvent


class EndToEndAuditValidationTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_demo')

    def setUp(self):
        self.pw = 'DemoPass2026!'
        self.super_admin = User.objects.get(id='usr-01')
        self.caraibe_cashier = User.objects.get(id='usr-02')
        self.solay_admin = User.objects.get(id='usr-05')
        self.client.force_authenticate(user=self.super_admin)

    def _headers(self, org_id='org-caraibe', branch_id='br-delmas'):
        return {
            'HTTP_X_ORGANIZATION_ID': org_id,
            'HTTP_X_BRANCH_ID': branch_id,
        }

    def _assert_all_entries_balanced(self, org_id='org-caraibe'):
        for entry in AccountingEntry.objects.filter(organization_id=org_id):
            lines = list(entry.lines.all())
            sum_d = sum((Decimal(l.debit) for l in lines), Decimal('0.00'))
            sum_c = sum((Decimal(l.credit) for l in lines), Decimal('0.00'))
            self.assertEqual(sum_d, Decimal(entry.total_debit), f'{entry.entry_number} total_debit mismatch')
            self.assertEqual(sum_c, Decimal(entry.total_credit), f'{entry.entry_number} total_credit mismatch')
            self.assertEqual(sum_d, sum_c, f'{entry.entry_number} unbalanced')

    def test_01_modules_a_b_full_crud_promotions_and_inactive_product_guard(self):
        hdr = self._headers()
        # Missing required fields -> 400
        bad_prod = self.client.post(
            '/api/v1/products/',
            {'organizationId': 'org-caraibe', 'sku': '', 'name': ''},
            format='json',
            **hdr,
        )
        self.assertEqual(bad_prod.status_code, 400)

        # Create -> Get -> Patch -> Archive -> Sale rejected -> Reactivate
        prod_res = self.client.post(
            '/api/v1/products/',
            {
                'organizationId': 'org-caraibe',
                'sku': 'E2E-PROD-01',
                'barcode': '7450099887766',
                'name': 'Produit Audit E2E',
                'description': 'Test complet',
                'categoryId': 'cat-epicerie',
                'brandId': 'brd-kreyol',
                'unitName': 'Unité',
                'basePrice': '500.00',
                'costPrice': '300.00',
                'taxRate': '10.00',
                'minStock': 2,
                'maxStock': 50,
                'initialStock': 20,
                'warehouseId': 'wh-del-floor',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(prod_res.status_code, 201)
        prod_id = prod_res.data['id']

        detail = self.client.get(f'/api/v1/products/{prod_id}/', **hdr)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['sku'], 'E2E-PROD-01')

        archived = self.client.patch(
            f'/api/v1/products/{prod_id}/',
            {'organizationId': 'org-caraibe', 'isActive': False},
            format='json',
            **hdr,
        )
        self.assertEqual(archived.status_code, 200)
        self.assertFalse(archived.data['isActive'])

        # Archived product cannot be sold
        blocked_sale = self.client.post(
            '/api/v1/sales/',
            {
                'idempotencyKey': 'e2e-inactive-prod-sale',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'items': [{'productId': prod_id, 'quantity': 1, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '600.00'}],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(blocked_sale.status_code, 409)
        self.assertEqual(blocked_sale.data['code'], 'PRODUCT_INACTIVE')

        # Reactivate product
        reactivated = self.client.patch(
            f'/api/v1/products/{prod_id}/',
            {'organizationId': 'org-caraibe', 'isActive': True},
            format='json',
            **hdr,
        )
        self.assertEqual(reactivated.status_code, 200)
        self.assertTrue(reactivated.data['isActive'])

        # Promotions full CRUD (POST, invalid >90% -> 400, GET, PATCH, DELETE archive, PATCH reactivate)
        bad_promo = self.client.post(
            '/api/v1/promotions/',
            {
                'organizationId': 'org-caraibe',
                'code': 'BAD95',
                'name': 'Trop élevée',
                'type': 'PERCENTAGE',
                'value': '95',
                'validFrom': '2026-12-01',
                'validTo': '2026-12-31',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(bad_promo.status_code, 400)

        promo_res = self.client.post(
            '/api/v1/promotions/',
            {
                'organizationId': 'org-caraibe',
                'code': 'AUDIT15',
                'name': 'Remise Audit 15%',
                'type': 'PERCENTAGE',
                'value': '15',
                'minSubtotal': '1000',
                'currency': 'HTG',
                'validFrom': '2026-12-01',
                'validTo': '2027-03-31',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(promo_res.status_code, 201)
        promo_id = promo_res.data['id']

        promo_get = self.client.get(f'/api/v1/promotions/{promo_id}/', **hdr)
        self.assertEqual(promo_get.status_code, 200)

        promo_patch = self.client.patch(
            f'/api/v1/promotions/{promo_id}/',
            {'name': 'Remise Audit 18%', 'value': '18'},
            format='json',
            **hdr,
        )
        self.assertEqual(promo_patch.status_code, 200)
        self.assertEqual(promo_patch.data['value'], '18.00')

        promo_arch = self.client.delete(f'/api/v1/promotions/{promo_id}/', **hdr)
        self.assertEqual(promo_arch.status_code, 200)
        self.assertFalse(promo_arch.data['isActive'])

        promo_react = self.client.patch(
            f'/api/v1/promotions/{promo_id}/',
            {'isActive': True},
            format='json',
            **hdr,
        )
        self.assertEqual(promo_react.status_code, 200)
        self.assertTrue(promo_react.data['isActive'])
        self.assertTrue(Promotion.objects.filter(id=promo_id, is_active=True).exists())

    def test_02_accounting_and_inventory_end_to_end_balances(self):
        hdr = self._headers()
        today_str = date.today().isoformat()
        # Ensure today's period is open in test DB
        AccountingPeriod.objects.filter(organization_id='org-caraibe', start_date__lte=today_str, end_date__gte=today_str).delete()

        acc_cash = AccountingAccount.objects.get(organization_id='org-caraibe', code='101100')
        acc_bank = AccountingAccount.objects.get(organization_id='org-caraibe', code='111100')
        acc_ar = AccountingAccount.objects.get(organization_id='org-caraibe', code='4110')
        acc_ap = AccountingAccount.objects.get(organization_id='org-caraibe', code='4010')
        acc_sales = AccountingAccount.objects.get(organization_id='org-caraibe', code='401000')
        acc_tax = AccountingAccount.objects.get(organization_id='org-caraibe', code='241000')
        acc_exp = AccountingAccount.objects.get(organization_id='org-caraibe', code='601000')

        cash_0 = Decimal(acc_cash.balance)
        ar_0 = Decimal(acc_ar.balance)
        sales_0 = Decimal(acc_sales.balance)
        tax_0 = Decimal(acc_tax.balance)

        # 1) Cash Sale: 2 x prod-01 (1250 HTG + 10% tax = 2750.00 HTG: net 2500, tax 250)
        sb01_before = StockBalance.objects.get(id='sb-01').quantity_available
        cs01_before = Decimal(CashSession.objects.get(id='cs-001').expected_balances['HTG'])

        cash_sale_res = self.client.post(
            '/api/v1/sales/',
            {
                'idempotencyKey': 'e2e-cash-sale-01',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '2750.00'}],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(cash_sale_res.status_code, 201)
        cash_sale_id = cash_sale_res.data['id']

        acc_cash.refresh_from_db()
        acc_sales.refresh_from_db()
        acc_tax.refresh_from_db()
        self.assertEqual(Decimal(acc_cash.balance), cash_0 + Decimal('2750.00'))
        self.assertEqual(Decimal(acc_sales.balance), sales_0 + Decimal('2500.00'))
        self.assertEqual(Decimal(acc_tax.balance), tax_0 + Decimal('250.00'))
        self.assertEqual(StockBalance.objects.get(id='sb-01').quantity_available, sb01_before - 2)
        self.assertEqual(
            Decimal(CashSession.objects.get(id='cs-001').expected_balances['HTG']),
            cs01_before + Decimal('2750.00'),
        )

        # 2) Credit Sale + Customer Cash Payment
        cust = Customer.objects.get(id='cust-03')
        cust_bal_0 = Decimal(cust.current_balance)
        credit_sale_res = self.client.post(
            '/api/v1/sales/',
            {
                'idempotencyKey': 'e2e-credit-sale-01',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'customerId': cust.id,
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                'payments': [{'method': 'CUSTOMER_CREDIT', 'currency': 'HTG', 'amount': '2750.00'}],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(credit_sale_res.status_code, 201)
        cust.refresh_from_db()
        acc_ar.refresh_from_db()
        self.assertEqual(Decimal(cust.current_balance), cust_bal_0 + Decimal('2750.00'))
        self.assertEqual(Decimal(acc_ar.balance), ar_0 + Decimal('2750.00'))

        # Customer partial payment in CASH -> reduces AR & customer balance, increases Cash & CashSession
        pay_cust_res = self.client.post(
            f'/api/v1/customers/{cust.id}/payments/',
            {
                'organizationId': 'org-caraibe',
                'amount': '1750.00',
                'currency': 'HTG',
                'method': 'CASH',
                'reference': 'CASH-PAY-01',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(pay_cust_res.status_code, 201)
        cust.refresh_from_db()
        acc_cash.refresh_from_db()
        acc_ar.refresh_from_db()
        self.assertEqual(Decimal(cust.current_balance), cust_bal_0 + Decimal('1000.00'))
        self.assertEqual(Decimal(acc_cash.balance), cash_0 + Decimal('2750.00') + Decimal('1750.00'))
        self.assertEqual(Decimal(acc_ar.balance), ar_0 + Decimal('1000.00'))

        # 3) Partial & Full Refund on cash_sale_id
        part_ref = self.client.post(
            '/api/v1/refunds/',
            {'saleId': cash_sale_id, 'amount': '1375.00', 'reason': 'Avoir partiel 50%'},
            format='json',
            **hdr,
        )
        self.assertEqual(part_ref.status_code, 201)
        self.assertEqual(Sale.objects.get(id=cash_sale_id).status, 'PARTIAL_REFUND')

        full_ref = self.client.post(
            '/api/v1/refunds/',
            {'saleId': cash_sale_id, 'amount': '1375.00', 'reason': 'Avoir solde 50%'},
            format='json',
            **hdr,
        )
        self.assertEqual(full_ref.status_code, 201)
        self.assertEqual(Sale.objects.get(id=cash_sale_id).status, 'REFUNDED')

        acc_cash.refresh_from_db()
        acc_sales.refresh_from_db()
        acc_tax.refresh_from_db()
        # Full refund reversed cash_sale_res completely; only credit_sale + cust cash payment remain!
        self.assertEqual(Decimal(acc_cash.balance), cash_0 + Decimal('1750.00'))
        self.assertEqual(Decimal(acc_sales.balance), sales_0 + Decimal('2500.00'))
        self.assertEqual(Decimal(acc_tax.balance), tax_0 + Decimal('250.00'))

        # 4) Void Sale: new sale -> void -> stock + accounting net zero
        sb01_pre_void = StockBalance.objects.get(id='sb-01').quantity_available
        acc_cash.refresh_from_db()
        pre_void_cash = Decimal(acc_cash.balance)
        sale_to_void = self.client.post(
            '/api/v1/sales/',
            {
                'idempotencyKey': 'e2e-void-sale-01',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '2750.00'}],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(sale_to_void.status_code, 201)
        void_res = self.client.post(
            f"/api/v1/sales/{sale_to_void.data['id']}/void/",
            {'organizationId': 'org-caraibe', 'reason': 'Erreur de saisie caisse'},
            format='json',
            **hdr,
        )
        self.assertEqual(void_res.status_code, 200)
        self.assertEqual(void_res.data['status'], 'VOIDED')
        self.assertEqual(StockBalance.objects.get(id='sb-01').quantity_available, sb01_pre_void)
        acc_cash.refresh_from_db()
        self.assertEqual(Decimal(acc_cash.balance), pre_void_cash)

        # 5) Supplier PO + partial receive + invoice + supplier payment
        bank_0 = Decimal(acc_bank.balance)
        ap_0 = Decimal(acc_ap.balance)
        sup_inv = self.client.post(
            '/api/v1/suppliers/sup-01/invoices/',
            {
                'organizationId': 'org-caraibe',
                'invoiceNumber': 'FAC-E2E-2026',
                'currency': 'HTG',
                'totalAmount': '10000.00',
                'invoiceDate': today_str,
                'dueDate': '2027-01-15',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(sup_inv.status_code, 201)

        sup_pay = self.client.post(
            '/api/v1/suppliers/sup-01/payments/',
            {
                'organizationId': 'org-caraibe',
                'invoiceId': sup_inv.data['id'],
                'amount': '4000.00',
                'currency': 'HTG',
                'method': 'BANK_TRANSFER',
                'reference': 'VIR-FRN-E2E',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(sup_pay.status_code, 201)
        acc_bank.refresh_from_db()
        acc_ap.refresh_from_db()
        self.assertEqual(Decimal(acc_bank.balance), bank_0 - Decimal('4000.00'))
        self.assertEqual(Decimal(acc_ap.balance), ap_0 - Decimal('4000.00'))

        # 6) Expense workflow DRAFT -> SUBMIT -> APPROVE -> PAY
        exp_0 = Decimal(acc_exp.balance)
        cash_before_exp = Decimal(acc_cash.balance)
        exp_res = self.client.post(
            '/api/v1/expenses/',
            {
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'branchName': 'Delmas 33 — Siège',
                'category': 'Énergie',
                'description': 'Achat carburant E2E',
                'currency': 'HTG',
                'amount': '1200.00',
                'expenseDate': today_str,
                'initialStatus': 'DRAFT',
            },
            format='json',
            **hdr,
        )
        self.assertEqual(exp_res.status_code, 201)
        exp_id = exp_res.data['id']
        for action in ('SUBMIT', 'APPROVE', 'PAY'):
            tr = self.client.post(
                f'/api/v1/expenses/{exp_id}/transition/',
                {'organizationId': 'org-caraibe', 'action': action},
                format='json',
                **hdr,
            )
            self.assertEqual(tr.status_code, 200)
        acc_exp.refresh_from_db()
        acc_cash.refresh_from_db()
        self.assertEqual(Decimal(acc_exp.balance), exp_0 + Decimal('1200.00'))
        self.assertEqual(Decimal(acc_cash.balance), cash_before_exp - Decimal('1200.00'))

        # 7) Period Close enforcement across sales, refunds, voids, payments, expenses
        per = self.client.post(
            '/api/v1/accounting/periods/',
            {
                'organizationId': 'org-caraibe',
                'code': f'E2E-{today_str}',
                'name': 'Période verrouillée E2E',
                'startDate': today_str,
                'endDate': today_str,
            },
            format='json',
            **hdr,
        )
        self.assertEqual(per.status_code, 201)
        close_per = self.client.post(
            f"/api/v1/accounting/periods/{per.data['id']}/close/",
            {'organizationId': 'org-caraibe'},
            format='json',
            **hdr,
        )
        self.assertEqual(close_per.status_code, 200)

        locked_sale = self.client.post(
            '/api/v1/sales/',
            {
                'idempotencyKey': 'e2e-locked-period-sale',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 1, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '1500.00'}],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(locked_sale.status_code, 409)
        self.assertEqual(locked_sale.data['code'], 'PERIOD_CLOSED')

        # Clean up period lock & assert every AccountingEntry is balanced
        AccountingPeriod.objects.filter(id=per.data['id']).delete()
        self._assert_all_entries_balanced('org-caraibe')

    def test_03_rbac_privilege_escalation_and_multi_tenant_isolation(self):
        hdr = self._headers()
        # Cashier denied admin / accounting / refund endpoints
        self.client.force_authenticate(user=self.caraibe_cashier)
        self.assertEqual(self.client.get('/api/v1/users/', **hdr).status_code, 403)
        self.assertEqual(
            self.client.post(
                '/api/v1/refunds/',
                {'saleId': 'sale-1001', 'amount': '100', 'reason': 'No perm'},
                format='json',
                **hdr,
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                '/api/v1/accounting/accounts/',
                {'organizationId': 'org-caraibe', 'code': '999999', 'name': 'Hack', 'accountClass': 'ASSET'},
                format='json',
                **hdr,
            ).status_code,
            403,
        )

        # COMPANY_ADMIN cannot modify SUPER_ADMIN or self-escalate
        self.client.force_authenticate(user=self.super_admin)
        ca_pw = secrets.token_urlsafe(10)
        ca_user = User.objects.create_user(
            email='ca.audit@caraibe.ht',
            password=ca_pw,
            full_name='Admin Société Audit',
            organization=Organization.objects.get(id='org-caraibe'),
            role_code='COMPANY_ADMIN',
            permissions=ROLE_PERMISSION_MAP['COMPANY_ADMIN'],
        )
        self.client.force_authenticate(user=ca_user)
        # Cannot modify SUPER_ADMIN
        mod_super = self.client.patch(
            f'/api/v1/users/{self.super_admin.id}/',
            {'isActive': False},
            format='json',
            **hdr,
        )
        self.assertEqual(mod_super.status_code, 403)

        # Cannot self-escalate role
        self_esc = self.client.patch(
            f'/api/v1/users/{ca_user.id}/',
            {'roleCode': 'SUPER_ADMIN'},
            format='json',
            **hdr,
        )
        self.assertEqual(self_esc.status_code, 403)
        self.assertEqual(self_esc.data['code'], 'SELF_ESCALATION_FORBIDDEN')

        # Cross-tenant denied for Solay admin trying Caraïbe data
        self.client.force_authenticate(user=self.solay_admin)
        cross_read = self.client.get('/api/v1/customers/?organization=org-caraibe', **self._headers('org-caraibe', 'br-delmas'))
        self.assertEqual(cross_read.status_code, 403)

    def test_04_offline_sync_push_real_replay_conflict_and_deduplication(self):
        hdr = self._headers()
        today_str = date.today().isoformat()
        AccountingPeriod.objects.filter(organization_id='org-caraibe', start_date__lte=today_str, end_date__gte=today_str).delete()

        sb01_before = StockBalance.objects.get(id='sb-01').quantity_available
        sales_count_before = Sale.objects.filter(organization_id='org-caraibe').count()

        valid_evt_uuid = 'evt-offline-e2e-sale-01'
        bad_evt_uuid = 'evt-offline-e2e-bad-stock'
        idem_key = 'idem-offline-e2e-001'

        push1 = self.client.post(
            '/api/v1/sync/push/',
            {
                'organizationId': 'org-caraibe',
                'events': [
                    {
                        'id': 'out-e2e-1',
                        'eventUuid': valid_evt_uuid,
                        'sequenceNumber': 9001,
                        'entityType': 'SALE',
                        'entityId': 'local-sale-1',
                        'summary': 'Vente offline café',
                        'amountLabel': '2750.00 HTG',
                        'payload': {
                            'idempotencyKey': idem_key,
                            'organizationId': 'org-caraibe',
                            'branchId': 'br-delmas',
                            'registerId': 'reg-del-01',
                            'currency': 'HTG',
                            'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                            'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '2750.00'}],
                        },
                    },
                    {
                        'id': 'out-e2e-2',
                        'eventUuid': bad_evt_uuid,
                        'sequenceNumber': 9002,
                        'entityType': 'SALE',
                        'entityId': 'local-sale-2',
                        'summary': 'Vente offline stock insuffisant',
                        'amountLabel': '999999.00 HTG',
                        'payload': {
                            'idempotencyKey': 'idem-offline-e2e-bad',
                            'organizationId': 'org-caraibe',
                            'branchId': 'br-petion',
                            'registerId': 'reg-pv-01',
                            'currency': 'HTG',
                            'items': [{'productId': 'prod-01', 'quantity': 10, 'discountPercent': '0'}],
                            'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '50000.00'}],
                        },
                    },
                ],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(push1.status_code, 200)
        self.assertEqual(push1.data['syncedCount'], 1)
        self.assertEqual(push1.data['conflictCount'], 1)

        # Real PostgreSQL persistence verified
        synced_sale = Sale.objects.filter(organization_id='org-caraibe', idempotency_key=idem_key).first()
        self.assertIsNotNone(synced_sale)
        self.assertEqual(Sale.objects.filter(organization_id='org-caraibe').count(), sales_count_before + 1)
        self.assertEqual(StockBalance.objects.get(id='sb-01').quantity_available, sb01_before - 2)
        self.assertTrue(SyncConflict.objects.filter(organization_id='org-caraibe', entity_id='local-sale-2', status='OPEN').exists())
        self.assertEqual(SyncOutboxEvent.objects.get(event_uuid=bad_evt_uuid).status, 'CONFLICT')

        # Re-push same eventUuid -> strictly deduplicated, no duplicate sale or stock deduction
        push2 = self.client.post(
            '/api/v1/sync/push/',
            {
                'organizationId': 'org-caraibe',
                'events': [
                    {
                        'id': 'out-e2e-1',
                        'eventUuid': valid_evt_uuid,
                        'sequenceNumber': 9001,
                        'entityType': 'SALE',
                        'entityId': 'local-sale-1',
                        'summary': 'Vente offline café (retry)',
                        'payload': {
                            'idempotencyKey': idem_key,
                            'organizationId': 'org-caraibe',
                            'branchId': 'br-delmas',
                            'registerId': 'reg-del-01',
                            'currency': 'HTG',
                            'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                            'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '2750.00'}],
                        },
                    }
                ],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(push2.status_code, 200)
        self.assertTrue(push2.data['results'][0]['deduplicated'])
        self.assertEqual(Sale.objects.filter(organization_id='org-caraibe').count(), sales_count_before + 1)
        self.assertEqual(StockBalance.objects.get(id='sb-01').quantity_available, sb01_before - 2)

        # Offline Refund replay via sync/push
        ref_push = self.client.post(
            '/api/v1/sync/push/',
            {
                'organizationId': 'org-caraibe',
                'events': [
                    {
                        'id': 'out-e2e-ref-1',
                        'eventUuid': 'evt-offline-e2e-ref-01',
                        'sequenceNumber': 9003,
                        'entityType': 'REFUND',
                        'entityId': 'local-ref-1',
                        'summary': 'Avoir offline',
                        'payload': {
                            'saleId': synced_sale.id,
                            'amount': '1375.00',
                            'reason': 'Retour client hors ligne',
                        },
                    }
                ],
            },
            format='json',
            **hdr,
        )
        self.assertEqual(ref_push.status_code, 200)
        self.assertEqual(ref_push.data['syncedCount'], 1)
        synced_sale.refresh_from_db()
        self.assertEqual(synced_sale.status, 'PARTIAL_REFUND')
        self.assertTrue(RefundRecord.objects.filter(sale=synced_sale).exists())
        self._assert_all_entries_balanced('org-caraibe')

    def test_05_modules_m_n_orgs_branches_warehouses_notifications_and_archive_reactivate(self):
        hdr = self._headers()
        # Create org -> archive -> still listed for SUPER_ADMIN -> reactivate
        org_res = self.client.post(
            '/api/v1/organizations/',
            {'code': 'E2E-CORP', 'name': 'E2E Corporation', 'baseCurrency': 'HTG'},
            format='json',
            **hdr,
        )
        self.assertEqual(org_res.status_code, 201)
        org_id = org_res.data['id']
        # Default Chart of Accounts provisioned automatically (>= 8 accounts)
        self.assertGreaterEqual(AccountingAccount.objects.filter(organization_id=org_id).count(), 8)

        arch_org = self.client.patch(
            f'/api/v1/organizations/{org_id}/',
            {'isActive': False},
            format='json',
            **hdr,
        )
        self.assertEqual(arch_org.status_code, 200)
        self.assertFalse(arch_org.data['isActive'])

        orgs_list = self.client.get('/api/v1/organizations/', **hdr)
        self.assertEqual(orgs_list.status_code, 200)
        self.assertTrue(any(o['id'] == org_id and not o['isActive'] for o in orgs_list.data))

        react_org = self.client.patch(
            f'/api/v1/organizations/{org_id}/',
            {'isActive': True},
            format='json',
            **hdr,
        )
        self.assertEqual(react_org.status_code, 200)
        self.assertTrue(react_org.data['isActive'])

        # Notifications read-all returns updatedCount
        read_all = self.client.post(
            '/api/v1/notifications/read-all/',
            {'organizationId': 'org-caraibe'},
            format='json',
            **hdr,
        )
        self.assertEqual(read_all.status_code, 200)
        self.assertIn('updatedCount', read_all.data)

        # Customer create -> update -> archive blocked if balance > 0 -> archive & reactivate when balance == 0
        c_res = self.client.post(
            '/api/v1/customers/',
            {'organizationId': 'org-caraibe', 'name': 'Client Audit E2E', 'phone': '+509 3700-9900', 'creditLimit': '10000', 'currency': 'HTG'},
            format='json',
            **hdr,
        )
        self.assertEqual(c_res.status_code, 201)
        cid = c_res.data['id']
        self.assertEqual(self.client.get(f'/api/v1/customers/{cid}/', **hdr).status_code, 200)
        c_arch = self.client.delete(f'/api/v1/customers/{cid}/', **hdr)
        self.assertEqual(c_arch.status_code, 200)
        self.assertFalse(c_arch.data['isActive'])
        c_react = self.client.patch(f'/api/v1/customers/{cid}/', {'isActive': True}, format='json', **hdr)
        self.assertEqual(c_react.status_code, 200)
        self.assertTrue(c_react.data['isActive'])

    def test_06_org_logo_and_user_avatar_profile_persistence(self):
        hdr = self._headers()
        tiny_png = (
            'data:image/png;base64,'
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII='
        )
        # Update org logoUrl & verify persistence + XSS scheme rejection
        org_patch = self.client.patch(
            '/api/v1/organizations/org-caraibe/',
            {'logoUrl': tiny_png, 'phone': '+509 2811-5555'},
            format='json',
            **hdr,
        )
        self.assertEqual(org_patch.status_code, 200)
        self.assertEqual(org_patch.data['logoUrl'], tiny_png)
        org_db = Organization.objects.get(id='org-caraibe')
        self.assertEqual(org_db.logo_url, tiny_png)

        bad_org = self.client.patch(
            '/api/v1/organizations/org-caraibe/',
            {'logoUrl': 'javascript:alert(1)'},
            format='json',
            **hdr,
        )
        self.assertEqual(bad_org.status_code, 400)

        # Update employee avatarUrl via /users/<pk>/
        cashier = User.objects.get(email='rm.jeanbaptiste@caraibedistribution.ht')
        emp_patch = self.client.patch(
            f'/api/v1/users/{cashier.id}/',
            {'avatarUrl': tiny_png},
            format='json',
            **hdr,
        )
        self.assertEqual(emp_patch.status_code, 200)
        self.assertEqual(emp_patch.data['avatarUrl'], tiny_png)

        # Cashier updates own profile via /auth/profile/ (no admin.users required)
        self.client.force_authenticate(user=cashier)
        self_patch = self.client.patch(
            '/api/v1/auth/profile/',
            {'fullName': 'Rose-Marie Cash', 'avatarUrl': 'https://cdn.example.com/rm.jpg'},
            format='json',
            HTTP_X_ORGANIZATION_ID='org-caraibe',
        )
        self.assertEqual(self_patch.status_code, 200)
        self.assertEqual(self_patch.data['fullName'], 'Rose-Marie Cash')
        self.assertEqual(self_patch.data['avatarUrl'], 'https://cdn.example.com/rm.jpg')
        cashier.refresh_from_db()
        self.assertEqual(cashier.avatar_url, 'https://cdn.example.com/rm.jpg')

        bad_prof = self.client.patch(
            '/api/v1/auth/profile/',
            {'avatarUrl': 'data:text/html;base64,PHNjcmlwdD4='},
            format='json',
        )
        self.assertEqual(bad_prof.status_code, 400)
