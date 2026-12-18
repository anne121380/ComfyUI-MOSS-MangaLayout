import importlib.util
import json
import sys
import unittest
from pathlib import Path

import torch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('moss_inset_test', ROOT/'__init__.py', submodule_search_locations=[str(ROOT)])
pkg = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = pkg
spec.loader.exec_module(pkg)
from moss_inset_test import nodes, structured_tools as st, moss_preview as mp


class InsetTest(unittest.TestCase):
    def setUp(self):
        self.rect = dict(x=0,y=0,w=256,h=256)
        self.inset = dict(points=[[80,48],[208,48],[176,176],[48,176]],z=1)
        self.page = torch.rand(1,256,256,3)
        self.panels = [self.rect,self.inset]

    def editor(self):
        return nodes.MOSSMangaLayoutEditor().run(256,256,'','','',json.dumps(dict(panels=self.panels)))

    def region(self,n):
        prompt,_,reg = st.MOSSStructuredPrompt().run(self.editor()[0],'{}',n)
        self.assertNotIn('_moss_insets',prompt)
        return reg

    def repaint(self,n):
        return st.MOSSPanelCandidate().run(self.page,torch.ones(1,96,96,3),self.region(n),'采用候选格',False)[0]

    def test_guide_and_region(self):
        self.rect.update(y=16,h=224)
        self.panels.insert(1,dict(x=10,y=28,w=236,h=210))
        prompt,w,h,preview,guide=self.editor()
        self.assertEqual(guide.shape,preview.shape)
        self.assertEqual(guide.unique().tolist(),[0,1])
        self.assertEqual(nodes.MOSSMangaLayoutEditor.RETURN_NAMES,('layout_prompt','width','height','preview','PANEL_GUIDE'))
        self.assertIn('MOSSPanelRegionMap',pkg.NODE_CLASS_MAPPINGS)
        colors=nodes.MOSSPanelRegionMap().run(prompt,w,h)[0]
        self.assertTrue((colors[0,35:47,120]==1).all())
        self.assertFalse((colors[0,34,120]==1).all())
        self.assertTrue((guide[0,47:50,120]==0).all())
        self.assertTrue((guide[0,35:47,120]==1).all())

    def test_crop_and_alpha(self):
        reg=self.region(2)
        self.assertEqual(st.pixel_box(json.loads(reg)['bbox'],json.loads(reg),256,256),(48,48,208,176))
        crop=st.MOSSPanelCrop().run(self.page,reg)[0]
        self.assertTrue(torch.equal(crop,self.page[:,48:176,48:208]))
        out=self.repaint(2)
        y,x=torch.meshgrid(torch.arange(256)+.5,torch.arange(256)+.5,indexing='ij')
        outside=(y<48)|(y>176)|(x<92-y/4)|(x>220-y/4)
        self.assertTrue(torch.equal(out[:,outside],self.page[:,outside]))
        self.assertTrue((out[0,90,120]==1).all())
        self.assertTrue(((out[0,52,120]>self.page[0,52,120])&(out[0,52,120]<1)).all())

    def test_background(self):
        out=self.repaint(1)
        self.assertTrue(torch.equal(out[:,35:190,90:160],self.page[:,35:190,90:160]))
        self.assertTrue((out[0,24,100]==1).all())

    def test_layer_rank_and_resize(self):
        self.panels.insert(0,dict(points=[[120,60],[180,60],[175,132],[110,132]],z=3))
        self.page=torch.rand(1,128,512,3)
        out=self.repaint(3)
        self.assertTrue(torch.equal(out[:,30:66,245:340],self.page[:,30:66,245:340]))
        self.assertTrue((out[0,76,170]==1).all())

    def test_bowtie(self):
        self.inset['points']=[[1,1],[100,100],[100,1],[1,100]]
        with self.assertRaises(ValueError): self.editor()

    def test_stable_order(self):
        self.rect.update(panel_id=1)
        self.inset.update(panel_id=3)
        self.panels=[dict(self.rect,panel_id=2),self.inset,self.rect]
        state={'characters':[{'id':'a','outfit':'base'}], 'panels':{
            '1':{'actors':{'a':{'outfit':'red coat','action':'first'}}},
            '2':{'actors':{'a':{'action':'second'}}},
            '3':{'actors':{'a':{'outfit':'blue coat'}}}}}
        text,caption,reg=st.MOSSStructuredPrompt().run(self.editor()[0],json.dumps(state),1)
        self.assertIn('action=second',caption)
        self.assertIn('outfit=red coat',caption)
        self.assertNotIn('blue coat',caption)
        self.assertNotIn('_moss_slots',text)
        self.assertNotIn('points',json.loads(reg))

    def test_mask_matches_paste(self):
        self.page.zero_()
        self.inset['texts']=[dict(x=100,y=90,w=40,h=40,text='Test')]
        for protected in (False,True):
            for n in (1,2):
                reg=self.region(n)
                _,mask,preview=st.MOSSPanelCrop().run(self.page,reg,768,protected)
                candidate=torch.ones_like(self.page)
                out,_=st.MOSSPanelCandidate().run(self.page,candidate,reg,'采用候选格',protected)
                self.assertTrue(torch.allclose(mask,out[...,0],atol=1e-6))
                self.assertEqual(mask.shape,(1,256,256))
                if n==2:
                    self.assertEqual(float(mask[0,110,120]),float(not protected))
                    self.assertTrue((preview[0,52,120,:2]>0).all())
                    self.assertEqual(preview[0,48,120,1],0)
                    self.assertEqual(preview[0,68,120,0],0)
                    self.assertEqual(bool(preview[0,80,120,0]>0),protected)

    def test_custom_parameters(self):
        data=dict(panels=self.panels,inset_options=dict(ink=5,halo=24,guard=5,feather=0))
        prompt,w,h,_,guide=nodes.MOSSMangaLayoutEditor().run(256,256,'','','',json.dumps(data))
        self.assertTrue((guide[0,46:51,120]==0).all())
        colors=nodes.MOSSPanelRegionMap().run(prompt,w,h)[0]
        self.assertTrue((colors[0,22:48,120]==1).all())
        _,_,reg=st.MOSSStructuredPrompt().run(prompt,'{}',2)
        mask=st.MOSSPanelCrop().run(self.page,reg)[1]
        self.assertEqual(mask.unique().tolist(),[0,1])
        self.assertEqual(mask[0,52,120],0)
        self.assertEqual(mask[0,53,120],1)

    def test_slanted_edge_text_is_checked(self):
        def codes(texts):
            self.inset['texts']=texts
            result=mp.compile_preview({'layout_json':json.dumps({'panels':self.panels}),'width':256,'height':256})
            self.assertTrue(result['success'],result)
            return [w['code'] for w in result['warnings']]

        # The box fits the inset's axis-aligned bbox but crosses its right slant.
        self.assertIn('text_outside_panel',codes([dict(x=180,y=140,w=20,h=20,text='outside slant')]))
        # The same size placed inward stays fully inside the quadrilateral.
        inside=codes([dict(x=100,y=80,w=60,h=60,text='inside')])
        self.assertNotIn('text_outside_panel',inside)
        self.assertNotIn('text_in_other_panel',inside)

    def test_concave_inset_rectangle_check(self):
        # A dart-shaped inset has a reflex notch at (40, 50). This tall text
        # rectangle has top corners in one wing and bottom corners in the other,
        # but the excluded notch passes through its middle.
        dart=[[0,0],[100,50],[0,100],[40,50]]
        self.assertFalse(mp.geom.rect_inside_quad(30,20,8,60,dart))
        self.assertTrue(mp.geom.rect_inside_quad(80,44,8,12,dart))

    def test_old_examples(self):
        for name in ('page','only','redo'):
            graph=json.loads((ROOT/'workflows'/f'moss_manga_{name}.api.json').read_bytes())
            fields=next(n['inputs'] for n in graph.values() if n['class_type']=='MOSSMangaLayoutEditor')
            s,w,h,preview,guide=nodes.MOSSMangaLayoutEditor().run(**fields)
            self.assertNotIn('_moss_insets',s)
            self.assertEqual(guide.shape,preview.shape)
            self.assertEqual(guide.shape,(1,h,w,3))

if __name__=='__main__': unittest.main(verbosity=2)
