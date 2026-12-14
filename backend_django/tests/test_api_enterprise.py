from datetime import date, datetime, timezone as dt_tz
from decimal import Decimal
import secrets

from django.urls import reverse
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.catalog.models import Brand, Category, Product, Promotion
from apps.core.models import Branch, CashRegister, Organization, Warehouse
from apps.core.permissions import ROLE_PERMISSION_MAP
from apps.finance.models import AccountingEntry, CashSession, ExchangeRate
from apps.inventory.models import StockBalance
from apps.sales.models import Customer, Sale
from apps.sync_engine.models import SyncConflict


class PosEnterpriseBackendTests(APITestCase):
    def setUp(self):
        self.pw_admin = secrets.token_urlsafe(12)
        self.pw_cashier = secrets.token_urlsafe(12)
        self.pw_solay = secrets.token_urlsafe(12)

        self.org1 = Organization.objects.create(
            id='org-caraibe',
            code='CAR-DIST',
            name='Caraïbe Distribution S.A.',
            legal_name='Caraïbe Distribution S.A.',
            base_currency='HTG',
            supported_currencies=['HTG', 'USD', 'EUR', 'DOP'],
        )
        self.org2 = Organization.objects.create(
            id='org-solay',
            code='SOL-ENR',
            name='Solay Énergie',
            legal_name='Solay Énergie S.A.',
            base_currency='USD',
            supported_currencies=['USD', 'HTG'],
        )

        self.br1 = Branch.objects.create(id='br-delmas', organization=self.org1, code='PAP-DEL33', name='Delmas 33', city='Port-au-Prince', is_main=True)
        self.br_pv = Branch.objects.create(id='br-petion', organization=self.org1, code='PV-PANAM', name='Pétion-Ville', city='Pétion-Ville')
        self.br2 = Branch.objects.create(id='br-gonaives', organization=self.org2, code='GON-MAIN', name='Gonaïves', city='Gonaïves', is_main=True)

        self.wh1 = Warehouse.objects.create(id='wh-del', organization=self.org1, branch=self.br1, code='WH1', name='Surface Delmas')
        self.wh2 = Warehouse.objects.create(id='wh-gon', organization=self.org2, branch=self.br2, code='WH2', name='Dépôt Solay')

        self.reg1 = CashRegister.objects.create(id='reg-del-01', organization=self.org1, branch=self.br1, code='C1', name='Caisse 1', status='OPEN')
        self.reg_closed = CashRegister.objects.create(id='reg-pv-01', organization=self.org1, branch=self.br_pv, code='C2', name='Caisse PV', status='CLOSED')
        self.reg2 = CashRegister.objects.create(id='reg-gon-01', organization=self.org2, branch=self.br2, code='CS1', name='Caisse Solay', status='OPEN')

        self.admin = User.objects.create_superuser(
            email='admin@caraibe.test',
            password=self.pw_admin,
            full_name='Admin Caraïbe',
            organization=self.org1,
            permissions=ROLE_PERMISSION_MAP['SUPER_ADMIN'],
        )
        self.cashier = User.objects.create_user(
            email='cashier@caraibe.test',
            password=self.pw_cashier,
            full_name='Caissier Caraïbe',
            organization=self.org1,
            role_code='CASHIER',
            permissions=ROLE_PERMISSION_MAP['CASHIER'],
        )
        self.solay_admin = User.objects.create_user(
            email='admin@solay.test',
            password=self.pw_solay,
            full_name='Admin Solay',
            organization=self.org2,
            role_code='COMPANY_ADMIN',
            permissions=ROLE_PERMISSION_MAP['COMPANY_ADMIN'],
        )

        cat1 = Category.objects.create(id='cat-1', organization=self.org1, code='CAF', name='Café')
        brd1 = Brand.objects.create(id='brd-1', organization=self.org1, name='Kreyòl')
        self.prod1 = Product.objects.create(
            id='prod-01', organization=self.org1, sku='CAF-500', name='Café 500g',
            category=cat1, brand=brd1, base_price='1250.00', cost_price='800.00',
            tax_rate='10.00', currency='HTG', min_stock=5, max_stock=100,
        )
        self.sb1 = StockBalance.objects.create(
            id='sb-01', organization=self.org1, branch=self.br1, warehouse=self.wh1,
            product=self.prod1, quantity_on_hand=20, quantity_available=20,
        )

        now = datetime(2026, 12, 14, 12, 0, tzinfo=dt_tz.utc)
        ExchangeRate.objects.create(
            id='fx-usd', organization=self.org1, from_currency='USD', to_currency='HTG',
            rate='132.500000', effective_from=now, updated_by='Sys',
        )
        self.promo_fixed = Promotion.objects.create(
            id='prm-fixed', organization=self.org1, code='CAFEPRO', name='Cafe Pro',
            type='FIXED_AMOUNT', value='500.00', min_subtotal='5000.00', currency='HTG',
            valid_from=date(2025, 1, 1), valid_to=date(2030, 12, 31),
        )
        self.cust = Customer.objects.create(
            id='cust-01', organization=self.org1, code='CLI-1', name='Claire',
            credit_limit='2000.00', current_balance='0.00', currency='HTG',
        )
        self.conflict = SyncConflict.objects.create(
            id='conf-1', organization=self.org1, entity_type='PRODUCT', entity_id='prod-01',
            entity_label='Café 500g', edge_value='1200', central_value='1250', detected_at=now,
        )

    def _auth_as(self, email: str, password: str):
        res = self.client.post(reverse('auth-token'), {'email': email, 'password': password}, format='json')
        self.assertEqual(res.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['token']}")
        return res.data

    def test_auth_rejects_bad_password_and_locks_bootstrap(self):
        bad = self.client.post(reverse('auth-token'), {'email': 'admin@caraibe.test', 'password': 'wrong'}, format='json')
        self.assertEqual(bad.status_code, 401)
        boot = self.client.post(reverse('auth-bootstrap-admin'), {'email': 'x@y.ht', 'password': 'Password123'}, format='json')
        self.assertEqual(boot.status_code, 403)

    def test_multi_tenant_isolation_blocks_solay_from_caraibe(self):
        self._auth_as('admin@solay.test', self.pw_solay)
        res = self.client.get(reverse('products-collection') + '?organization=org-caraibe')
        self.assertEqual(res.status_code, 403)

    def test_atomic_sale_idempotency_promo_and_double_entry(self):
        self._auth_as('admin@caraibe.test', self.pw_admin)
        payload = {
            'idempotencyKey': 'idem-sale-001',
            'organizationId': 'org-caraibe',
            'branchId': 'br-delmas',
            'registerId': 'reg-del-01',
            'currency': 'HTG',
            'promoCode': 'CAFEPRO',
            'items': [{'productId': 'prod-01', 'quantity': 4, 'discountPercent': '0'}],
            'payments': [
                {'method': 'CASH', 'currency': 'USD', 'amount': '20.00'},
                {'method': 'MONCASH', 'currency': 'HTG', 'amount': '2300.00'},
            ],
        }
        r1 = self.client.post(reverse('sales-collection'), payload, format='json')
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r1.data['grandTotal'], '4950.00')

        # Replay idempotency key: must return existing 200 and not deduct stock twice
        r2 = self.client.post(reverse('sales-collection'), payload, format='json')
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.data['id'], r1.data['id'])
        self.sb1.refresh_from_db()
        self.assertEqual(self.sb1.quantity_available, 16)

        entry = AccountingEntry.objects.get(reference=r1.data['receiptNumber'])
        self.assertEqual(entry.total_debit, Decimal('4950.00'))
        self.assertEqual(entry.total_credit, Decimal('4950.00'))

    def test_cashier_cannot_apply_unauthorized_discount_or_price_override(self):
        self._auth_as('cashier@caraibe.test', self.pw_cashier)
        res = self.client.post(
            reverse('sales-collection'),
            {
                'idempotencyKey': 'idem-cashier-rbac',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'promoCode': 'CAFEPRO',
                'items': [{'productId': 'prod-01', 'quantity': 4, 'overrideUnitPrice': '10.00', 'discountPercent': '30'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '5500.00'}],
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data['grandTotal'], '5500.00')
        self.assertEqual(res.data['totalDiscount'], '0.00')

    def test_credit_limit_rejection_and_refund_overrefund_guard(self):
        self._auth_as('admin@caraibe.test', self.pw_admin)
        over_credit = self.client.post(
            reverse('sales-collection'),
            {
                'idempotencyKey': 'idem-credit-over',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'customerId': 'cust-01',
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 2, 'discountPercent': '0'}],
                'payments': [{'method': 'CUSTOMER_CREDIT', 'currency': 'HTG', 'amount': '2750.00'}],
            },
            format='json',
        )
        self.assertEqual(over_credit.status_code, 409)
        self.cust.refresh_from_db()
        self.assertEqual(self.cust.current_balance, Decimal('0.00'))

        ok_sale = self.client.post(
            reverse('sales-collection'),
            {
                'idempotencyKey': 'idem-sale-ref',
                'organizationId': 'org-caraibe',
                'branchId': 'br-delmas',
                'registerId': 'reg-del-01',
                'currency': 'HTG',
                'items': [{'productId': 'prod-01', 'quantity': 1, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '1375.00'}],
            },
            format='json',
        )
        self.assertEqual(ok_sale.status_code, 201)

        over_ref = self.client.post(
            reverse('refunds-collection'),
            {'saleId': ok_sale.data['id'], 'amount': '2000.00', 'reason': 'Trop élevé'},
            format='json',
        )
        self.assertEqual(over_ref.status_code, 400)

        exact_ref = self.client.post(
            reverse('refunds-collection'),
            {'saleId': ok_sale.data['id'], 'amount': '1375.00', 'reason': 'Retour complet'},
            format='json',
        )
        self.assertEqual(exact_ref.status_code, 201)
        self.assertEqual(Sale.objects.get(id=ok_sale.data['id']).status, 'REFUNDED')

    def test_cash_session_open_close_variance_and_sync_push(self):
        self._auth_as('admin@caraibe.test', self.pw_admin)
        opened = self.client.post(
            reverse('cash-session-open'),
            {'organizationId': 'org-caraibe', 'registerId': 'reg-pv-01', 'openingHTG': '5000.00', 'openingUSD': '100.00'},
            format='json',
        )
        self.assertEqual(opened.status_code, 201)

        closed = self.client.post(
            reverse('cash-session-close', args=[opened.data['id']]),
            {'countedHTG': '4850.00', 'countedUSD': '100.00', 'notes': 'Écart compté'},
            format='json',
        )
        self.assertEqual(closed.status_code, 200)
        self.assertEqual(closed.data['variance']['HTG'], '-150.00')

        pushed = self.client.post(
            reverse('sync-push'),
            {
                'organizationId': 'org-caraibe',
                'events': [{'id': 'out-1', 'eventUuid': 'uuid-1', 'sequenceNumber': 1, 'branchId': 'br-delmas', 'entityType': 'SALE', 'entityId': 'sale-x', 'summary': 'Test'}],
            },
            format='json',
        )
        self.assertEqual(pushed.status_code, 200)
        self.assertEqual(pushed.data['syncedCount'], 1)

    def test_user_invitation_creation_activation_and_rbac_guards(self):
        self._auth_as('admin@caraibe.test', self.pw_admin)
        invited = self.client.post(
            reverse('users-list'),
            {
                'organizationId': 'org-caraibe',
                'fullName': 'Nadine Test',
                'email': 'nadine.test@caraibe.ht',
                'roleCode': 'BRANCH_MANAGER',
                'branchIds': ['br-delmas', 'br-petion'],
                'defaultBranchId': 'br-petion',
                'invitationMode': 'INVITE',
            },
            format='json',
        )
        self.assertEqual(invited.status_code, 201)
        self.assertEqual(invited.data['invitationStatus'], 'INVITED')
        self.assertTrue(invited.data.get('inviteToken'))

        # Accept invite and authenticate
        new_pw = secrets.token_urlsafe(12)
        accepted = self.client.post(
            reverse('auth-accept-invite'),
            {'inviteToken': invited.data['inviteToken'], 'password': new_pw},
            format='json',
        )
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.data['user']['email'], 'nadine.test@caraibe.ht')

        # Self-lockout blocked
        self_deactivate = self.client.patch(
            reverse('users-detail', args=[self.admin.id]),
            {'isActive': False},
            format='json',
        )
        self.assertEqual(self_deactivate.status_code, 400)

        # COMPANY_ADMIN cannot create SUPER_ADMIN
        self._auth_as('admin@solay.test', self.pw_solay)
        escalate = self.client.post(
            reverse('users-list'),
            {
                'organizationId': 'org-solay',
                'fullName': 'Escalated',
                'email': 'esc@solay.ht',
                'roleCode': 'SUPER_ADMIN',
                'invitationMode': 'INVITE',
            },
            format='json',
        )
        self.assertEqual(escalate.status_code, 403)

