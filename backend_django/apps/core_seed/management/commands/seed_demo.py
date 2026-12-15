import os
from datetime import date, datetime, timezone as dt_tz
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import User
from apps.catalog.models import Brand, Category, PriceList, Product, ProductVariant, Promotion
from apps.core.models import (
    AppNotification,
    Branch,
    CashRegister,
    Device,
    Organization,
    Warehouse,
)
from apps.core.permissions import ROLE_PERMISSION_MAP
from apps.finance.models import AccountingAccount, AccountingPeriod, CashSession, ExchangeRate, PaymentMethodConfig
from apps.finance.services import ensure_default_accounts
from apps.inventory.models import StockBalance, Supplier
from apps.sales.models import Customer
from apps.sync_engine.models import SyncConflict


class Command(BaseCommand):
    help = 'Initialise le jeu de données multi-sociétés (Caraïbe Distribution S.A. & Solay Énergie).'

    def add_arguments(self, parser):
        parser.add_argument(
            '--password',
            type=str,
            default=os.environ.get('SEED_USER_PASSWORD', ''),
            help='Mot de passe initial des comptes de démonstration (ou variable SEED_USER_PASSWORD).',
        )

    def handle(self, *args, **options):
        password = (options.get('password') or '').strip()
        if len(password) < 8:
            raise CommandError(
                'Fournissez un mot de passe initial (>= 8 caractères) via --password ou SEED_USER_PASSWORD.'
            )

        with transaction.atomic():
            org1, _ = Organization.objects.update_or_create(
                id='org-caraibe',
                defaults={
                    'code': 'CAR-DIST',
                    'name': 'Caraïbe Distribution S.A.',
                    'legal_name': 'Caraïbe Distribution & Commerce Général S.A.',
                    'tax_id': 'NIF-004-882-910-4',
                    'base_currency': 'HTG',
                    'supported_currencies': ['HTG', 'USD', 'EUR', 'DOP'],
                    'timezone': 'America/Port-au-Prince',
                    'country': 'HT',
                    'default_tax_rate': '10.00',
                    'address': 'Angle Rue Delmas 33 & Autoroute de Delmas, Port-au-Prince',
                    'phone': '+509 2814-4400',
                    'email': 'direction@caraibedistribution.ht',
                    'is_active': True,
                },
            )
            org2, _ = Organization.objects.update_or_create(
                id='org-solay',
                defaults={
                    'code': 'SOL-ENR',
                    'name': 'Solay Énergie & Quincaillerie',
                    'legal_name': 'Solay Matériaux et Solutions Solaires S.A.',
                    'tax_id': 'NIF-009-315-772-1',
                    'base_currency': 'USD',
                    'supported_currencies': ['USD', 'HTG', 'DOP'],
                    'timezone': 'America/Port-au-Prince',
                    'country': 'HT',
                    'default_tax_rate': '10.00',
                    'address': 'Boulevard Jean-Jacques Dessalines, Gonaïves',
                    'phone': '+509 2940-1180',
                    'email': 'admin@solayenergie.ht',
                    'is_active': True,
                },
            )

            br_del, _ = Branch.objects.update_or_create(
                id='br-delmas',
                defaults={'organization': org1, 'code': 'PAP-DEL33', 'name': 'Siège Delmas 33', 'city': 'Port-au-Prince', 'is_main': True},
            )
            br_pv, _ = Branch.objects.update_or_create(
                id='br-petion',
                defaults={'organization': org1, 'code': 'PV-PANAM', 'name': 'Succursale Pétion-Ville', 'city': 'Pétion-Ville'},
            )
            br_gon, _ = Branch.objects.update_or_create(
                id='br-gonaives',
                defaults={'organization': org2, 'code': 'GON-MAIN', 'name': 'Dépôt Central Gonaïves', 'city': 'Gonaïves', 'is_main': True},
            )

            wh_del, _ = Warehouse.objects.update_or_create(
                id='wh-del-floor',
                defaults={'organization': org1, 'branch': br_del, 'code': 'WH-DEL-01', 'name': 'Surface de Vente Delmas', 'type': 'RETAIL_FLOOR'},
            )
            wh_pv, _ = Warehouse.objects.update_or_create(
                id='wh-pv-floor',
                defaults={'organization': org1, 'branch': br_pv, 'code': 'WH-PV-01', 'name': 'Magasin Pétion-Ville', 'type': 'RETAIL_FLOOR'},
            )
            wh_gon, _ = Warehouse.objects.update_or_create(
                id='wh-gon-main',
                defaults={'organization': org2, 'branch': br_gon, 'code': 'WH-GON-01', 'name': 'Entrepôt Solay Gonaïves', 'type': 'CENTRAL_DEPOT'},
            )

            CashRegister.objects.update_or_create(
                id='reg-del-01',
                defaults={'organization': org1, 'branch': br_del, 'code': 'CAI-DEL-01', 'name': 'Caisse Principale #1', 'status': 'OPEN', 'active_session_id': 'cs-001', 'device_id': 'dev-01'},
            )
            CashRegister.objects.update_or_create(
                id='reg-pv-01',
                defaults={'organization': org1, 'branch': br_pv, 'code': 'CAI-PV-01', 'name': 'Caisse Pétion-Ville #1', 'status': 'CLOSED', 'device_id': 'dev-03'},
            )
            CashRegister.objects.update_or_create(
                id='reg-gon-01',
                defaults={'organization': org2, 'branch': br_gon, 'code': 'CAI-GON-01', 'name': 'Caisse Comptoir Gonaïves', 'status': 'OPEN', 'active_session_id': 'cs-004', 'device_id': 'dev-05'},
            )

            now = datetime(2026, 12, 14, 12, 0, tzinfo=dt_tz.utc)
            Device.objects.update_or_create(
                id='dev-01',
                defaults={'organization': org1, 'branch': br_del, 'code': 'POS-DEL-01', 'name': 'Terminal Tactile Caisse 1', 'type': 'POS_TERMINAL', 'os_version': 'Linux POS 24.04', 'last_heartbeat_at': now, 'sync_cursor': 4820, 'status': 'ONLINE'},
            )

            for u_spec in [
                ('usr-01', org1, ['br-delmas', 'br-petion'], 'br-delmas', 'Jean-Marc Laurent', 'jm.laurent@caraibedistribution.ht', 'SUPER_ADMIN', 'Super Administrateur', True),
                ('usr-02', org1, ['br-delmas'], 'br-delmas', 'Rose-Marie Jean-Baptiste', 'rm.jeanbaptiste@caraibedistribution.ht', 'CASHIER', 'Caissière Principale', False),
                ('usr-05', org2, ['br-gonaives'], 'br-gonaives', 'Marc-Antoine Joseph', 'ma.joseph@solayenergie.ht', 'COMPANY_ADMIN', 'Administrateur Société', False),
            ]:
                uid, u_org, brs, d_br, fname, email, role, rname, is_su = u_spec
                user, created = User.objects.update_or_create(
                    id=uid,
                    defaults={
                        'organization': u_org,
                        'branch_ids': brs,
                        'default_branch_id': d_br,
                        'full_name': fname,
                        'email': email,
                        'role_code': role,
                        'role_name': rname,
                        'permissions': ROLE_PERMISSION_MAP[role],
                        'is_active': True,
                        'is_staff': is_su,
                        'is_superuser': is_su,
                    },
                )
                if created:
                    user.set_password(password)
                    user.save(update_fields=['password'])

            cat1, _ = Category.objects.update_or_create(id='cat-epicerie', defaults={'organization': org1, 'code': 'EPIC', 'name': 'Épicerie & Café', 'product_count': 2})
            cat2, _ = Category.objects.update_or_create(id='cat-solaire', defaults={'organization': org2, 'code': 'SOLA', 'name': 'Stations & Panneaux Solaires', 'product_count': 1})
            brd1, _ = Brand.objects.update_or_create(id='brd-kreyol', defaults={'organization': org1, 'name': 'Café Kreyòl', 'country': 'Haïti', 'product_count': 1})
            brd2, _ = Brand.objects.update_or_create(id='brd-solaypro', defaults={'organization': org2, 'name': 'SolayPro', 'country': 'États-Unis', 'product_count': 1})

            p1, _ = Product.objects.update_or_create(
                id='prod-01',
                defaults={
                    'organization': org1, 'sku': 'CAF-KRY-500', 'barcode': '7450011200018',
                    'name': 'Café Kreyòl Arabica Moulu 500g', 'category': cat1, 'brand': brd1,
                    'unit_name': 'Paquet', 'base_price': '1250.00', 'cost_price': '810.00',
                    'tax_rate': '10.00', 'currency': 'HTG', 'min_stock': 25, 'max_stock': 300,
                },
            )
            ProductVariant.objects.update_or_create(
                id='var-01a',
                defaults={'product': p1, 'sku': 'CAF-KRY-500-M', 'barcode': '7450011200018', 'label': 'Moulu 500g', 'price_delta': '0.00', 'cost_price': '810.00'},
            )
            p_sol, _ = Product.objects.update_or_create(
                id='prod-sol-01',
                defaults={
                    'organization': org2, 'sku': 'SLY-INV-1000', 'barcode': '8901122330014',
                    'name': 'Station Solaire Hybride SolayPro 1000W', 'category': cat2, 'brand': brd2,
                    'unit_name': 'Unité', 'base_price': '590.00', 'cost_price': '435.00',
                    'tax_rate': '10.00', 'currency': 'USD', 'min_stock': 5, 'max_stock': 40,
                },
            )

            StockBalance.objects.update_or_create(
                id='sb-01',
                defaults={'organization': org1, 'branch': br_del, 'warehouse': wh_del, 'product': p1, 'quantity_on_hand': 84, 'quantity_reserved': 4, 'quantity_available': 80},
            )
            StockBalance.objects.update_or_create(
                id='sb-sol-01',
                defaults={'organization': org2, 'branch': br_gon, 'warehouse': wh_gon, 'product': p_sol, 'quantity_on_hand': 18, 'quantity_reserved': 2, 'quantity_available': 16},
            )

            ExchangeRate.objects.update_or_create(
                id='fx-01',
                defaults={'organization': org1, 'from_currency': 'USD', 'to_currency': 'HTG', 'rate': '132.500000', 'effective_from': now, 'updated_by': 'Système'},
            )
            ExchangeRate.objects.update_or_create(
                id='fx-02',
                defaults={'organization': org1, 'from_currency': 'EUR', 'to_currency': 'HTG', 'rate': '141.800000', 'effective_from': now, 'updated_by': 'Système'},
            )
            ExchangeRate.objects.update_or_create(
                id='fx-03',
                defaults={'organization': org1, 'from_currency': 'DOP', 'to_currency': 'HTG', 'rate': '2.210000', 'effective_from': now, 'updated_by': 'Système'},
            )

            Promotion.objects.update_or_create(
                id='prm-01',
                defaults={'organization': org1, 'code': 'NOEL2026', 'name': 'Remise Fin d’Année -5%', 'type': 'PERCENTAGE', 'value': '5.00', 'min_subtotal': '10000.00', 'currency': 'HTG', 'valid_from': date(2026, 12, 1), 'valid_to': date(2026, 12, 31)},
            )
            Promotion.objects.update_or_create(
                id='prm-02',
                defaults={'organization': org1, 'code': 'CAFEPRO', 'name': 'Offre Café B2B -500 HTG', 'type': 'FIXED_AMOUNT', 'value': '500.00', 'min_subtotal': '5000.00', 'currency': 'HTG', 'valid_from': date(2026, 12, 1), 'valid_to': date(2027, 1, 31)},
            )

            PriceList.objects.update_or_create(
                id='pl-01',
                defaults={'organization': org1, 'name': 'Tarif Public Détail HTG', 'currency': 'HTG', 'target_segment': 'RETAIL', 'discount_rule': 'Prix catalogue standard', 'item_count': 1},
            )

            Customer.objects.update_or_create(
                id='cust-01',
                defaults={'organization': org1, 'code': 'CLI-1001', 'name': 'Hôtel Mont-Joli S.A.', 'type': 'B2B', 'credit_limit': '250000.00', 'current_balance': '68400.00', 'currency': 'HTG'},
            )
            Customer.objects.update_or_create(
                id='cust-03',
                defaults={'organization': org1, 'code': 'CLI-1003', 'name': 'Claire-Marie Théodore', 'type': 'VIP', 'credit_limit': '35000.00', 'current_balance': '0.00', 'currency': 'HTG'},
            )
            Supplier.objects.update_or_create(
                id='sup-01',
                defaults={'organization': org1, 'code': 'FRN-001', 'name': 'Coopérative Caféière du Sud', 'contact_person': 'Wilner Édouard', 'phone': '+509 3411-8890', 'email': 'ventes@cafesud.ht', 'country': 'Haïti', 'currency': 'HTG'},
            )

            CashSession.objects.update_or_create(
                id='cs-001',
                defaults={'organization': org1, 'branch_id': 'br-delmas', 'branch_name': 'Siège Delmas 33', 'register_id': 'reg-del-01', 'register_name': 'Caisse Principale #1', 'cashier_name': 'Rose-Marie Jean-Baptiste', 'status': 'OPEN', 'opened_at': now, 'opening_balances': {'HTG': '25000.00', 'USD': '300.00', 'EUR': '0.00', 'DOP': '0.00'}, 'expected_balances': {'HTG': '25000.00', 'USD': '300.00', 'EUR': '0.00', 'DOP': '0.00'}},
            )
            CashSession.objects.update_or_create(
                id='cs-004',
                defaults={'organization': org2, 'branch_id': 'br-gonaives', 'branch_name': 'Dépôt Central Gonaïves', 'register_id': 'reg-gon-01', 'register_name': 'Caisse Comptoir Gonaïves', 'cashier_name': 'Marc-Antoine Joseph', 'status': 'OPEN', 'opened_at': now, 'opening_balances': {'HTG': '10000.00', 'USD': '500.00', 'EUR': '0.00', 'DOP': '0.00'}, 'expected_balances': {'HTG': '10000.00', 'USD': '500.00', 'EUR': '0.00', 'DOP': '0.00'}},
            )

            AccountingAccount.objects.update_or_create(
                id='acc-101',
                defaults={'organization': org1, 'code': '101100', 'name': 'Caisse Principale HTG', 'account_class': 'ASSET', 'currency': 'HTG', 'balance': '25000.00'},
            )
            AccountingAccount.objects.update_or_create(
                id='acc-401',
                defaults={'organization': org1, 'code': '401000', 'name': 'Ventes de Marchandises', 'account_class': 'REVENUE', 'currency': 'HTG', 'balance': '0.00'},
            )
            ensure_default_accounts(org1)
            ensure_default_accounts(org2)

            for p_org, p_prefix in [(org1, 'car'), (org2, 'sol')]:
                AccountingPeriod.objects.update_or_create(
                    organization=p_org,
                    code='2026-11',
                    defaults={
                        'id': f'per-{p_prefix}-2026-11',
                        'name': 'Novembre 2026 (Clôturé)',
                        'start_date': '2026-11-01',
                        'end_date': '2026-11-30',
                        'status': 'CLOSED',
                        'closed_by': 'Jean-Marc Laurent',
                        'closed_at': now,
                    },
                )
                AccountingPeriod.objects.update_or_create(
                    organization=p_org,
                    code='2026-12',
                    defaults={
                        'id': f'per-{p_prefix}-2026-12',
                        'name': 'Décembre 2026 (Ouvert)',
                        'start_date': '2026-12-01',
                        'end_date': '2026-12-31',
                        'status': 'OPEN',
                    },
                )

            SyncConflict.objects.update_or_create(
                id='conf-01',
                defaults={'organization': org1, 'entity_type': 'PRODUCT', 'entity_id': 'prod-01', 'entity_label': 'Café Kreyòl — Prix', 'edge_value': '1 200,00 HTG', 'central_value': '1 250,00 HTG', 'detected_at': now, 'status': 'OPEN'},
            )
            AppNotification.objects.update_or_create(
                id='notif-01',
                defaults={'organization': org1, 'severity': 'WARNING', 'title': 'Stock critique', 'message': 'Vérifier les seuils de réapprovisionnement.', 'category': 'STOCK', 'target_route': '/inventory'},
            )

        self.stdout.write(self.style.SUCCESS('Jeu de données multi-sociétés initialisé avec succès.'))
