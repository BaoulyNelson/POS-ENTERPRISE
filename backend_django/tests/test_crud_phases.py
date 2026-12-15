from decimal import Decimal
import secrets

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.catalog.models import Brand, Category, Product
from apps.core.models import Branch, CashRegister, Organization, RoleDefinition, Warehouse
from apps.core.permissions import ROLE_PERMISSION_MAP
from apps.finance.models import AccountingAccount, AccountingEntry, AccountingPeriod, CashSession, ExchangeRate
from apps.inventory.models import StockBalance, StockMovement, Supplier
from apps.sales.models import Customer, Sale


class CrudPhasesEnterpriseTests(APITestCase):
    def setUp(self):
        self.pw_admin = secrets.token_urlsafe(12)
        self.org = Organization.objects.create(
            id='org-caraibe',
            code='CAR-DIST',
            name='Caraïbe Distribution S.A.',
            legal_name='Caraïbe Distribution S.A.',
            base_currency='HTG',
            supported_currencies=['HTG', 'USD', 'EUR', 'DOP'],
        )
        self.br1 = Branch.objects.create(
            id='br-delmas',
            organization=self.org,
            code='DEL-33',
            name='Delmas 33',
            city='Port-au-Prince',
            is_main=True,
        )
        self.br2 = Branch.objects.create(
            id='br-petion',
            organization=self.org,
            code='PV-01',
            name='Pétion-Ville',
            city='Pétion-Ville',
            is_main=False,
        )
        self.wh1 = Warehouse.objects.create(
            id='wh-del',
            organization=self.org,
            branch=self.br1,
            code='WH-DEL',
            name='Dépôt Delmas',
            type='CENTRAL_DEPOT',
        )
        self.wh2 = Warehouse.objects.create(
            id='wh-pv',
            organization=self.org,
            branch=self.br2,
            code='WH-PV',
            name='Magasin PV',
            type='RETAIL_FLOOR',
        )
        self.reg1 = CashRegister.objects.create(
            id='reg-del-01',
            organization=self.org,
            branch=self.br1,
            code='C1',
            name='Caisse 1',
            status='OPEN',
        )
        self.admin = User.objects.create_superuser(
            email='admin@caraibe.test',
            password=self.pw_admin,
            full_name='Admin Caraïbe',
            organization=self.org,
            permissions=ROLE_PERMISSION_MAP['SUPER_ADMIN'],
        )
        self.cat = Category.objects.create(id='cat-1', organization=self.org, code='EPC', name='Épicerie')
        self.brand = Brand.objects.create(id='brd-1', organization=self.org, name='Kreyòl', country='Haïti')
        self.prod = Product.objects.create(
            id='prod-01',
            organization=self.org,
            sku='CAF-500',
            name='Café Kreyòl 500g',
            category=self.cat,
            brand=self.brand,
            base_price='1250.00',
            cost_price='800.00',
            tax_rate='10.00',
            currency='HTG',
            min_stock=5,
            max_stock=100,
        )
        self.sb1 = StockBalance.objects.create(
            id='sb-01',
            organization=self.org,
            branch=self.br1,
            warehouse=self.wh1,
            product=self.prod,
            quantity_on_hand=30,
            quantity_reserved=0,
            quantity_available=30,
        )
        self.customer = Customer.objects.create(
            id='cust-01',
            organization=self.org,
            code='CLI-01',
            name='Hôtel Mont-Joli',
            credit_limit='50000.00',
            current_balance='10000.00',
            currency='HTG',
        )
        self.supplier = Supplier.objects.create(
            id='sup-01',
            organization=self.org,
            code='FRN-01',
            name='Coopérative Sud',
            currency='HTG',
            current_balance='0.00',
        )
        self.acc_exp = AccountingAccount.objects.create(
            id='acc-601',
            organization=self.org,
            code='601000',
            name='Charges exploitation',
            account_class='EXPENSE',
            currency='HTG',
        )
        self.acc_cash = AccountingAccount.objects.create(
            id='acc-101',
            organization=self.org,
            code='101100',
            name='Caisse HTG',
            account_class='ASSET',
            currency='HTG',
        )
        res = self.client.post(
            reverse('auth-token'),
            {'email': 'admin@caraibe.test', 'password': self.pw_admin},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['token']}")

    def test_catalog_crud_duplicate_variants_and_dependency_guards(self):
        dup = self.client.post(
            reverse('product-duplicate', args=[self.prod.id]),
            {'organizationId': self.org.id},
            format='json',
        )
        self.assertEqual(dup.status_code, 201)
        self.assertTrue(dup.data['sku'].endswith('-CPY'))

        var_res = self.client.post(
            reverse('product-variants', args=[dup.data['id']]),
            {'organizationId': self.org.id, 'sku': 'CAF-500-VAR', 'label': '1 kg', 'priceDelta': '800.00', 'costPrice': '1400.00'},
            format='json',
        )
        self.assertEqual(var_res.status_code, 201)

        # Category in use cannot be hard deleted -> 409
        cat_del = self.client.delete(reverse('category-detail', args=[self.cat.id]))
        self.assertEqual(cat_del.status_code, 409)
        cat_arch = self.client.delete(reverse('category-detail', args=[self.cat.id]) + '?archive=1')
        self.assertEqual(cat_arch.status_code, 200)
        self.assertFalse(cat_arch.data['isActive'])

    def test_inventory_reserve_transfer_and_purchasing_lifecycle(self):
        rsv = self.client.post(
            reverse('stock-balance-reserve', args=[self.sb1.id]),
            {'organizationId': self.org.id, 'quantity': 5, 'reason': 'Réservation test'},
            format='json',
        )
        self.assertEqual(rsv.status_code, 200)
        self.assertEqual(rsv.data['quantityReserved'], 5)
        self.assertEqual(rsv.data['quantityAvailable'], 25)

        rel = self.client.post(
            reverse('stock-balance-release', args=[self.sb1.id]),
            {'organizationId': self.org.id, 'quantity': 5, 'reason': 'Libération test'},
            format='json',
        )
        self.assertEqual(rel.status_code, 200)
        self.assertEqual(rel.data['quantityAvailable'], 30)

        tr = self.client.post(
            reverse('stock-transfers-collection'),
            {
                'organizationId': self.org.id,
                'fromWarehouseId': self.wh1.id,
                'toWarehouseId': self.wh2.id,
                'lines': [{'productId': self.prod.id, 'quantity': 10}],
                'dispatchNow': True,
            },
            format='json',
        )
        self.assertEqual(tr.status_code, 201)
        rec_tr = self.client.post(
            reverse('stock-transfer-transition', args=[tr.data['id'], 'receive']),
            {'organizationId': self.org.id},
            format='json',
        )
        self.assertEqual(rec_tr.status_code, 200)
        self.assertEqual(rec_tr.data['status'], 'RECEIVED')
        self.assertEqual(StockBalance.objects.get(warehouse=self.wh2, product=self.prod).quantity_on_hand, 10)

        po = self.client.post(
            reverse('purchase-orders-collection'),
            {
                'organizationId': self.org.id,
                'branchId': self.br1.id,
                'warehouseId': self.wh1.id,
                'supplierId': self.supplier.id,
                'currency': 'HTG',
                'saveAsDraft': True,
                'lines': [{'productId': self.prod.id, 'orderedQty': 10, 'unitCost': '750.00'}],
            },
            format='json',
        )
        self.assertEqual(po.status_code, 201)
        self.assertEqual(po.data['status'], 'DRAFT')

        self.client.post(reverse('purchase-order-transition', args=[po.data['id']]), {'organizationId': self.org.id, 'action': 'SUBMIT'}, format='json')
        self.client.post(reverse('purchase-order-transition', args=[po.data['id']]), {'organizationId': self.org.id, 'action': 'APPROVE'}, format='json')

        partial = self.client.post(
            reverse('purchase-order-receive', args=[po.data['id']]),
            {'organizationId': self.org.id, 'receivedLines': [{'productId': self.prod.id, 'quantity': 4}]},
            format='json',
        )
        self.assertEqual(partial.status_code, 200)
        self.assertEqual(partial.data['status'], 'PARTIAL_RECEIVED')

        complete = self.client.post(
            reverse('purchase-order-receive', args=[po.data['id']]),
            {'organizationId': self.org.id, 'receivedLines': [{'productId': self.prod.id, 'quantity': 6}]},
            format='json',
        )
        self.assertEqual(complete.status_code, 200)
        self.assertEqual(complete.data['status'], 'RECEIVED')

        ret = self.client.post(
            reverse('purchase-returns-collection'),
            {'organizationId': self.org.id, 'poId': po.data['id'], 'productId': self.prod.id, 'quantity': 2, 'reason': 'Lot défectueux'},
            format='json',
        )
        self.assertEqual(ret.status_code, 201)
        self.assertTrue(StockMovement.objects.filter(reference_code=ret.data['returnNumber']).exists())

    def test_sale_void_and_cash_movement_and_payment_method_guards(self):
        sale_res = self.client.post(
            reverse('sales-collection'),
            {
                'idempotencyKey': 'idem-void-001',
                'organizationId': self.org.id,
                'branchId': self.br1.id,
                'registerId': self.reg1.id,
                'currency': 'HTG',
                'items': [{'productId': self.prod.id, 'quantity': 2, 'discountPercent': '0'}],
                'payments': [{'method': 'CASH', 'currency': 'HTG', 'amount': '2750.00'}],
            },
            format='json',
        )
        self.assertEqual(sale_res.status_code, 201)
        self.sb1.refresh_from_db()
        self.assertEqual(self.sb1.quantity_available, 28)

        void_res = self.client.post(
            reverse('sale-void', args=[sale_res.data['id']]),
            {'organizationId': self.org.id, 'reason': 'Erreur saisie client'},
            format='json',
        )
        self.assertEqual(void_res.status_code, 200)
        self.assertEqual(void_res.data['status'], 'VOIDED')
        self.sb1.refresh_from_db()
        self.assertEqual(self.sb1.quantity_available, 30)

        no_ref = self.client.post(
            reverse('payment-records-collection'),
            {'organizationId': self.org.id, 'method': 'MONCASH', 'currency': 'HTG', 'amount': '500.00'},
            format='json',
        )
        self.assertEqual(no_ref.status_code, 400)

    def test_accounting_double_entry_reversal_period_lock_and_roles(self):
        bad_entry = self.client.post(
            reverse('accounting-entries-collection'),
            {
                'organizationId': self.org.id,
                'journalCode': 'J-OD',
                'reference': 'OD-ERR',
                'description': 'Déséquilibrée',
                'currency': 'HTG',
                'lines': [
                    {'accountCode': '601000', 'debit': '500.00', 'credit': '0.00'},
                    {'accountCode': '101100', 'debit': '0.00', 'credit': '450.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(bad_entry.status_code, 400)

        ok_entry = self.client.post(
            reverse('accounting-entries-collection'),
            {
                'organizationId': self.org.id,
                'journalCode': 'J-OD',
                'reference': 'OD-OK',
                'description': 'Écriture valide',
                'currency': 'HTG',
                'lines': [
                    {'accountCode': '601000', 'debit': '500.00', 'credit': '0.00'},
                    {'accountCode': '101100', 'debit': '0.00', 'credit': '500.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(ok_entry.status_code, 201)

        rev = self.client.post(
            reverse('accounting-entry-transition', args=[ok_entry.data['id']]),
            {'organizationId': self.org.id, 'action': 'REVERSE', 'reason': 'Annulation od'},
            format='json',
        )
        self.assertEqual(rev.status_code, 201)
        self.assertEqual(AccountingEntry.objects.get(id=ok_entry.data['id']).status, 'REVERSED')

        today_str = timezone.now().date().isoformat()
        period = self.client.post(
            reverse('accounting-periods-collection'),
            {'organizationId': self.org.id, 'code': 'PER-NOW', 'name': 'Période test', 'startDate': today_str, 'endDate': today_str},
            format='json',
        )
        self.assertEqual(period.status_code, 201)
        self.client.post(reverse('accounting-period-close', args=[period.data['id']]), {'organizationId': self.org.id}, format='json')

        locked_entry = self.client.post(
            reverse('accounting-entries-collection'),
            {
                'organizationId': self.org.id,
                'journalCode': 'J-OD',
                'reference': 'OD-LOCKED',
                'description': 'Période close',
                'currency': 'HTG',
                'lines': [
                    {'accountCode': '601000', 'debit': '100.00', 'credit': '0.00'},
                    {'accountCode': '101100', 'debit': '0.00', 'credit': '100.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(locked_entry.status_code, 409)

        # Roles & Branch archival guards
        role_res = self.client.post(
            reverse('roles-collection'),
            {'organizationId': self.org.id, 'code': 'CAISSE_SUP', 'name': 'Superviseur Caisse', 'permissions': ['cash.view', 'cash.open_close']},
            format='json',
        )
        self.assertEqual(role_res.status_code, 201)
        del_role = self.client.delete(reverse('role-detail', args=[role_res.data['id']]))
        self.assertEqual(del_role.status_code, 204)

        main_arch = self.client.patch(
            reverse('branch-detail', args=[self.br1.id]),
            {'isActive': False},
            format='json',
        )
        self.assertEqual(main_arch.status_code, 409)
